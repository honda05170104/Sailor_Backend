import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import User from '../../models/User.js';
import Inventory from '../../models/Inventory.js';
import StockMovement from '../../models/StockMovement.js';
import Transaction from '../../models/Transaction.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { getStoreById, requireStore } from '../../data/stores.js';
import { getLifetimeSpend } from '../../services/vip.js';
import {
  addDays,
  ymdFromParts,
  zonedInstant,
  zonedParts,
} from '../../services/globalConfig.js';
import {
  generateTxnNo,
  normalizeInvoiceType,
  normalizePaymentMethod,
  paymentMethodLabel,
  invoiceTypeLabel,
} from '../../services/transactions.js';
import { addQuantity } from './inventory.service.js';

const SEARCH_LIMIT = 80;
const NOTE_LIMIT = 500;

function fail(field, message, code = ErrorCode.BAD_REQUEST) {
  throw new AppError({ field, message }, code);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wholeNumber(value, field, min) {
  const raw = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isInteger(raw) || raw < min) {
    fail(field, min <= 0 ? '數量要是 0 以上的整數' : '數量要是正整數');
  }
  return raw;
}

function lineName(product, variant) {
  const productName = String(product.name || '').trim();
  const variantName = String(variant.name || variant.optionValue || '').trim();
  if (!variantName || variantName === productName) return productName || '商品';
  return `${productName} ${variantName}`.trim();
}

function requirePosStore(store) {
  if (!store?.storeId) {
    fail('store', '結帳請用門市 POS 帳號', ErrorCode.FORBIDDEN);
  }
  const branch = requireStore(store.id || store.storeId);
  if (!branch) fail('store', '找不到分店', ErrorCode.NOT_FOUND);
  return branch;
}

async function inTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function listTodayTransactions({ store } = {}) {
  const branch = requirePosStore(store);
  const timeZone = 'Asia/Taipei';
  const today = zonedParts(new Date(), timeZone);
  const tomorrow = addDays(today, 1);
  const fromAt = zonedInstant(timeZone, today.year, today.month, today.day);
  const toAt = zonedInstant(timeZone, tomorrow.year, tomorrow.month, tomorrow.day);
  const transactions = await Transaction.find({
    branch: branch._id,
    $expr: {
      $and: [
        { $gte: [{ $ifNull: ['$orderedAt', '$createdAt'] }, fromAt] },
        { $lt: [{ $ifNull: ['$orderedAt', '$createdAt'] }, toAt] },
      ],
    },
  })
    .sort({ orderedAt: -1, createdAt: -1 })
    .limit(200);

  return {
    storeId: branch.storeId,
    storeName: branch.name,
    date: ymdFromParts(today),
    transactions: transactions.map((txn) => txn.toSafeJSON()),
  };
}

export async function searchCheckoutVariants({ q, category, store } = {}) {
  const branch = requirePosStore(store);
  const keyword = String(q || '').trim();
  const categories = String(category || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

  if (!keyword && !categories.length) {
    return { storeId: branch.storeId, storeName: branch.name, variants: [] };
  }

  const filter = {};
  if (categories.length === 1) filter.category = categories[0];
  else if (categories.length > 1) filter.category = { $in: categories };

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

  const products = await Product.find(filter)
    .sort({ category: 1, name: 1 })
    .limit(keyword ? 40 : 60);

  const needle = keyword.toLowerCase();
  const hits = [];
  for (const product of products) {
    const productMatched =
      !needle ||
      String(product.name || '')
        .toLowerCase()
        .includes(needle) ||
      String(product.category || '')
        .toLowerCase()
        .includes(needle);

    for (const variant of product.variants || []) {
      if (!productMatched) {
        const haystack = [variant.name, variant.sku, variant.barcode, variant.optionValue]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) continue;
      }
      hits.push({ product, variant });
      if (hits.length >= SEARCH_LIMIT) break;
    }
    if (hits.length >= SEARCH_LIMIT) break;
  }

  const externalIds = hits.map((hit) => hit.variant.externalId);
  const rows = externalIds.length
    ? await Inventory.find({
        variantExternalId: { $in: externalIds },
        storeId: branch.storeId,
      })
    : [];
  const qty = new Map(rows.map((row) => [row.variantExternalId, row.quantity]));

  return {
    storeId: branch.storeId,
    storeName: branch.name,
    variants: hits.map(({ product, variant }) => ({
      productId: product._id,
      productName: product.name,
      category: product.category || '',
      variantExternalId: variant.externalId,
      variantName: variant.name || variant.optionValue || '',
      sku: variant.sku || '',
      barcode: variant.barcode || '',
      price: Number.isFinite(variant.price) ? variant.price : 0,
      stock: qty.get(variant.externalId) || 0,
    })),
  };
}

export async function createCheckout({
  store,
  userId,
  items,
  paymentMethod,
  invoiceType,
  invoice,
  note,
  employeeCode,
}) {
  const branch = requirePosStore(store);
  const payment = normalizePaymentMethod(paymentMethod);
  if (!payment) fail('paymentMethod', '請選擇結帳方式');
  const invoiceKind = normalizeInvoiceType(invoiceType);
  if (!invoiceKind) fail('invoiceType', '請選擇發票');
  const invoiceValue = String(invoice ?? '').trim();
  if (invoiceKind === 'carrier' && !invoiceValue) {
    fail('invoice', '請輸入載具號碼');
  }
  if (invoiceValue.length > 80) fail('invoice', '發票號碼太長');
  const text = String(note ?? '').trim();
  if (text.length > NOTE_LIMIT) fail('note', '備註太長');

  if (!mongoose.isValidObjectId(userId)) {
    fail('userId', '請選擇會員', ErrorCode.BAD_REQUEST);
  }
  const user = await User.findById(userId);
  if (!user) fail('userId', '找不到會員', ErrorCode.NOT_FOUND);

  if (!Array.isArray(items) || !items.length) {
    fail('items', '請加入商品');
  }

  const lines = [];
  const seen = new Set();
  for (const [index, item] of items.entries()) {
    const productId = String(item?.productId || '').trim();
    const variantExternalId = String(item?.variantExternalId || '').trim();
    const field = `items.${index}`;
    if (!mongoose.isValidObjectId(productId)) {
      fail(field, '商品資料不正確');
    }
    if (!variantExternalId) fail(field, '請選擇規格');
    const key = `${productId}:${variantExternalId}`;
    if (seen.has(key)) fail(field, '同一個規格請合併數量');
    seen.add(key);
    const quantity = wholeNumber(item?.quantity, field, 1);
    const product = await Product.findById(productId);
    if (!product) fail(field, '找不到商品', ErrorCode.NOT_FOUND);
    const variant = (product.variants || []).find((row) => row.externalId === variantExternalId);
    if (!variant) fail(field, '找不到規格', ErrorCode.NOT_FOUND);
    const unitPrice = Number.isFinite(variant.price) ? variant.price : 0;
    lines.push({
      productId: product._id,
      variantExternalId: variant.externalId,
      name: lineName(product, variant),
      sku: variant.sku || '',
      barcode: variant.barcode || '',
      unitPrice,
      quantity,
      subtotal: unitPrice * quantity,
    });
  }

  const totalAmount = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const code = String(employeeCode || '').trim();
  const now = new Date();
  const txnNo = generateTxnNo(now);
  const storeCheck = getStoreById(branch.storeId);

  const transaction = await inTransaction(async (session) => {
    for (const line of lines) {
      await addQuantity(session, {
        productId: line.productId,
        variantExternalId: line.variantExternalId,
        storeId: branch.storeId,
        delta: -line.quantity,
      });
      await StockMovement.create(
        [
          {
            variantExternalId: line.variantExternalId,
            productId: line.productId,
            storeId: branch.storeId,
            type: 'sale',
            quantity: -line.quantity,
            employeeCode: code,
            note: `結帳 ${txnNo}`,
          },
        ],
        { session, ordered: true }
      );
    }

    const [created] = await Transaction.create(
      [
        {
          user: user._id,
          branch: branch._id,
          txnNo,
          externalOrderId: txnNo,
          orderNo: txnNo,
          customerName: user.displayName || '',
          customerMobile: user.mobile || '',
          source: '門市結帳',
          orderStatus: 'completed',
          paymentStatus: 'paid',
          paymentMethod: payment,
          invoiceType: invoiceKind,
          invoice: invoiceValue,
          totalAmount,
          staff: code,
          note: text,
          items: lines.map((line) => ({
            name: line.name,
            sku: line.sku,
            barcode: line.barcode,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            subtotal: line.subtotal,
          })),
          importedAt: now,
          orderedAt: now,
        },
      ],
      { session, ordered: true }
    );
    return created;
  });

  const totalSpend = await getLifetimeSpend(user._id);
  await User.updateOne({ _id: user._id }, { $set: { totalSpend } });

  return {
    transaction: {
      ...transaction.toSafeJSON(),
      paymentMethodLabel: paymentMethodLabel(payment),
      invoiceTypeLabel: invoiceTypeLabel(invoiceKind),
      branch: storeCheck
        ? { id: storeCheck.id, storeId: storeCheck.storeId, name: storeCheck.name }
        : transaction.toSafeJSON().branch,
    },
  };
}
