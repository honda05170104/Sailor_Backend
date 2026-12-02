import crypto from 'crypto';
import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import Inventory from '../../models/Inventory.js';
import ProductCategoryTree from '../../models/ProductCategoryTree.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';

const PAGE_SIZE = 20;
const LABEL_LIMIT = 80;
const NAME_LIMIT = 120;
const NOTE_LIMIT = 2000;

function fail(field, message, code = ErrorCode.BAD_REQUEST) {
  throw new AppError({ field, message }, code);
}

function pageNumber(page) {
  const n = Number.parseInt(page, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return n;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanText(value, field, { required = false, max = 200 } = {}) {
  const text = String(value ?? '').trim();
  if (!text) {
    if (required) fail(field, '此欄位必填');
    return '';
  }
  if (text.length > max) fail(field, '內容太長');
  return text;
}

function newId(prefix = '') {
  return `${prefix}${crypto.randomUUID()}`;
}

function listFilter(q, category) {
  const filter = {};
  const names = String(category || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 1) filter.category = names[0];
  else if (names.length > 1) filter.category = { $in: names };

  const keyword = String(q || '').trim();
  if (keyword) {
    const pattern = new RegExp(escapeRegex(keyword), 'i');
    filter.$or = [
      { name: pattern },
      { category: pattern },
      { 'variants.name': pattern },
      { 'variants.sku': pattern },
      { 'variants.barcode': pattern },
    ];
  }
  return filter;
}

function walkTree(nodes, visit) {
  for (const node of nodes || []) {
    visit(node);
    if (node.children?.length) walkTree(node.children, visit);
  }
}

function findNode(nodes, id, parent = null) {
  for (const node of nodes || []) {
    if (node.id === id) return { node, parent, siblings: nodes };
    if (node.children?.length) {
      const hit = findNode(node.children, id, node);
      if (hit) return hit;
    }
  }
  return null;
}

function leafCategories(nodes) {
  const leaves = [];
  walkTree(nodes, (node) => {
    const category = String(node.category || '').trim();
    if (category) leaves.push(category);
  });
  return leaves;
}

function collectIds(nodes, into = new Set()) {
  walkTree(nodes, (node) => into.add(node.id));
  return into;
}

function sanitizeNode(raw) {
  const id = cleanText(raw?.id, 'id', { required: true, max: 120 });
  const label = cleanText(raw?.label, 'label', { required: true, max: LABEL_LIMIT });
  const category = cleanText(raw?.category, 'category', { max: LABEL_LIMIT });
  const children = Array.isArray(raw?.children)
    ? raw.children.map((child) => sanitizeNode(child))
    : undefined;
  const node = { id, label };
  if (category) node.category = category;
  if (children) node.children = children;
  return node;
}

function sanitizeTree(tree) {
  if (!Array.isArray(tree)) fail('tree', '目錄格式不正確');
  const nodes = tree.map((node) => sanitizeNode(node));
  const ids = [...collectIds(nodes)];
  if (ids.length !== new Set(ids).size) fail('tree', '目錄 id 重複');
  const categories = leafCategories(nodes);
  if (categories.length !== new Set(categories).size) {
    fail('category', '目錄名稱重複');
  }
  return nodes;
}

async function loadTreeDoc() {
  return ProductCategoryTree.getOrCreate();
}

export async function listProducts({ q, category, page } = {}) {
  const filter = listFilter(q, category);
  const total = await Product.countDocuments(filter);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(pageNumber(page), pageCount);
  const products = await Product.find(filter)
    .sort({ category: 1, name: 1 })
    .skip((current - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE);

  return {
    products: products.map((product) => product.toListJSON()),
    total,
    page: current,
    pageSize: PAGE_SIZE,
    pageCount,
  };
}

export async function getProductsOverview() {
  const doc = await loadTreeDoc();
  const treeLeaves = leafCategories(doc.tree);
  const [productCount, categoryNames, variantAgg] = await Promise.all([
    Product.countDocuments({}),
    Product.distinct('category'),
    Product.aggregate([
      { $project: { variantCount: { $size: { $ifNull: ['$variants', []] } } } },
      { $group: { _id: null, total: { $sum: '$variantCount' } } },
    ]),
  ]);
  const usedCategories = categoryNames
    .map((name) => String(name || '').trim())
    .filter(Boolean);
  const directoryCount = new Set([...treeLeaves, ...usedCategories]).size;
  return {
    productCount,
    variantCount: variantAgg[0]?.total || 0,
    directoryCount,
    uncategorizedCount: await Product.countDocuments({
      $or: [{ category: '' }, { category: null }, { category: { $exists: false } }],
    }),
  };
}

export async function listCategories() {
  const doc = await loadTreeDoc();
  const fromTree = leafCategories(doc.tree);
  const fromProducts = await Product.distinct('category');
  const categories = [
    ...new Set(
      [...fromTree, ...fromProducts]
        .map((name) => String(name || '').trim())
        .filter(Boolean)
    ),
  ].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  return { categories };
}

export async function getCategoryTree() {
  const doc = await loadTreeDoc();
  return doc.toSafeJSON();
}

export async function replaceCategoryTree(tree) {
  const next = sanitizeTree(tree);
  const doc = await loadTreeDoc();
  doc.tree = next;
  await doc.save();
  return doc.toSafeJSON();
}

export async function createCategoryNode({ parentId = null, label, asLeaf = true } = {}) {
  const name = cleanText(label, 'label', { required: true, max: LABEL_LIMIT });
  const doc = await loadTreeDoc();
  const tree = Array.isArray(doc.tree) ? doc.tree : [];
  const usedIds = collectIds(tree);
  const usedCategories = new Set(leafCategories(tree));

  let id = name;
  let n = 2;
  while (usedIds.has(id)) {
    id = `${name}-${n}`;
    n += 1;
  }

  if (asLeaf && usedCategories.has(name)) {
    fail('label', '這個目錄名稱已存在');
  }

  const node = asLeaf
    ? { id, label: name, category: name }
    : { id, label: name, children: [] };

  if (!parentId) {
    tree.push(node);
  } else {
    const hit = findNode(tree, parentId);
    if (!hit) fail('parentId', '找不到上層目錄', ErrorCode.NOT_FOUND);
    if (!Array.isArray(hit.node.children)) hit.node.children = [];
    hit.node.children.push(node);
  }

  doc.tree = sanitizeTree(tree);
  await doc.save();
  return { tree: doc.tree, node };
}

export async function updateCategoryNode(id, { label } = {}) {
  const nodeId = cleanText(id, 'id', { required: true, max: 120 });
  const name = cleanText(label, 'label', { required: true, max: LABEL_LIMIT });
  const doc = await loadTreeDoc();
  const tree = Array.isArray(doc.tree) ? doc.tree : [];
  const hit = findNode(tree, nodeId);
  if (!hit) fail('id', '找不到目錄', ErrorCode.NOT_FOUND);

  const oldCategory = String(hit.node.category || '').trim();
  const usedCategories = new Set(
    leafCategories(tree).filter((item) => item !== oldCategory)
  );
  if (oldCategory && usedCategories.has(name)) {
    fail('label', '這個目錄名稱已存在');
  }

  hit.node.label = name;
  if (oldCategory) {
    hit.node.category = name;
    if (oldCategory !== name) {
      await Product.updateMany(
        { category: oldCategory },
        { $set: { category: name } }
      );
    }
  }

  doc.tree = sanitizeTree(tree);
  await doc.save();
  return { tree: doc.tree, node: hit.node };
}

export async function deleteCategoryNode(id) {
  const nodeId = cleanText(id, 'id', { required: true, max: 120 });
  const doc = await loadTreeDoc();
  const tree = Array.isArray(doc.tree) ? doc.tree : [];
  const hit = findNode(tree, nodeId);
  if (!hit) fail('id', '找不到目錄', ErrorCode.NOT_FOUND);

  const categories = leafCategories([hit.node]);
  if (categories.length) {
    const count = await Product.countDocuments({ category: { $in: categories } });
    if (count > 0) {
      fail('id', '這個目錄還有主商品，無法刪除', ErrorCode.CONFLICT);
    }
  }
  if (hit.node.children?.length) {
    fail('id', '請先刪除子目錄', ErrorCode.CONFLICT);
  }

  const index = hit.siblings.findIndex((item) => item.id === nodeId);
  if (index >= 0) hit.siblings.splice(index, 1);

  doc.tree = sanitizeTree(tree);
  await doc.save();
  return { tree: doc.tree };
}

function parseVariants(rawVariants, { requireOne = true } = {}) {
  if (!Array.isArray(rawVariants)) fail('variants', '規格格式不正確');
  if (requireOne && !rawVariants.length) fail('variants', '至少要有一個規格');

  return rawVariants.map((item, index) => {
    const field = `variants.${index}`;
    const name = cleanText(item?.name, `${field}.name`, { max: NAME_LIMIT });
    const sku = cleanText(item?.sku, `${field}.sku`, { max: 80 });
    const barcode = cleanText(item?.barcode, `${field}.barcode`, { max: 80 });
    const optionType = cleanText(item?.optionType, `${field}.optionType`, {
      max: 40,
    });
    const optionValue = cleanText(item?.optionValue, `${field}.optionValue`, {
      max: 80,
    });
    const priceRaw = item?.price;
    const price =
      typeof priceRaw === 'number' ? priceRaw : Number(String(priceRaw ?? '').trim());
    if (!Number.isFinite(price) || price < 0) {
      fail(`${field}.price`, '售價要是 0 以上的數字');
    }
    const externalId =
      cleanText(item?.externalId, `${field}.externalId`, { max: 120 }) ||
      newId('var_');
    const tags = Array.isArray(item?.tags)
      ? item.tags.map((tag) => String(tag || '').trim()).filter(Boolean)
      : [];
    return {
      ...(item?.id && mongoose.isValidObjectId(item.id) ? { _id: item.id } : {}),
      externalId,
      name,
      sku,
      barcode,
      optionType,
      optionValue,
      price,
      tags,
      isActive: item?.isActive !== false,
    };
  });
}

export async function getProduct(id) {
  if (!mongoose.isValidObjectId(id)) {
    fail('id', '找不到主商品', ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(id);
  if (!product) fail('id', '找不到主商品', ErrorCode.NOT_FOUND);
  return { product: product.toSafeJSON() };
}

export async function createProduct(body = {}) {
  const name = cleanText(body.name, 'name', { required: true, max: NAME_LIMIT });
  const category = cleanText(body.category, 'category', {
    required: true,
    max: LABEL_LIMIT,
  });
  const description = cleanText(body.description, 'description', {
    max: NOTE_LIMIT,
  });
  const handle = cleanText(body.handle, 'handle', { max: 120 });
  const variants = parseVariants(body.variants);

  const product = await Product.create({
    externalId: cleanText(body.externalId, 'externalId', { max: 120 }) || newId('prd_'),
    handle,
    category,
    name,
    description,
    variants,
  });
  return { product: product.toSafeJSON() };
}

export async function updateProduct(id, body = {}) {
  if (!mongoose.isValidObjectId(id)) {
    fail('id', '找不到主商品', ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(id);
  if (!product) fail('id', '找不到主商品', ErrorCode.NOT_FOUND);

  if (body.name !== undefined) {
    product.name = cleanText(body.name, 'name', { required: true, max: NAME_LIMIT });
  }
  if (body.category !== undefined) {
    product.category = cleanText(body.category, 'category', {
      required: true,
      max: LABEL_LIMIT,
    });
  }
  if (body.description !== undefined) {
    product.description = cleanText(body.description, 'description', {
      max: NOTE_LIMIT,
    });
  }
  if (body.handle !== undefined) {
    product.handle = cleanText(body.handle, 'handle', { max: 120 });
  }
  if (body.variants !== undefined) {
    product.variants = parseVariants(body.variants);
  }

  await product.save();
  return { product: product.toSafeJSON() };
}

export async function deleteProduct(id) {
  if (!mongoose.isValidObjectId(id)) {
    fail('id', '找不到主商品', ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(id);
  if (!product) fail('id', '找不到主商品', ErrorCode.NOT_FOUND);

  const variantIds = (product.variants || [])
    .map((variant) => variant.externalId)
    .filter(Boolean);
  await product.deleteOne();
  if (variantIds.length) {
    await Inventory.deleteMany({ variantExternalId: { $in: variantIds } });
  }
  return null;
}
