import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';

const PAGE_SIZE = 20;

function pageNumber(page) {
  const n = Number.parseInt(page, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return n;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

export async function listCategories() {
  const categories = await Product.distinct('category');
  return {
    categories: categories
      .map((name) => String(name || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'zh-Hant')),
  };
}

export async function getProduct(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError({ field: 'id', message: '找不到商品' }, ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(id);
  if (!product) {
    throw new AppError({ field: 'id', message: '找不到商品' }, ErrorCode.NOT_FOUND);
  }
  return { product: product.toSafeJSON() };
}
