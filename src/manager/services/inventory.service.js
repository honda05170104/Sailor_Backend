import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import Inventory from '../../models/Inventory.js';
import StockMovement from '../../models/StockMovement.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { getStoreById, listStores } from '../../data/stores.js';

const NOTE_LIMIT = 500;

function fail(field, message, code = ErrorCode.BAD_REQUEST) {
  throw new AppError({ field, message }, code);
}

function requireStoreId(value, field) {
  const store = getStoreById(value);
  if (!store) fail(field, '找不到分店', ErrorCode.NOT_FOUND);
  return store.storeId;
}

function wholeNumber(value, field, min) {
  const raw = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isInteger(raw) || raw < min) {
    fail(field, min === 0 ? '數量要是 0 以上的整數' : '數量要是正整數');
  }
  return raw;
}

function cleanNote(note) {
  const text = String(note ?? '').trim();
  if (text.length > NOTE_LIMIT) fail('note', '備註太長');
  return text;
}

function cleanEmployeeCode(employeeCode) {
  return String(employeeCode ?? '').trim();
}

async function requireVariant(productId, variantExternalId) {
  if (!mongoose.isValidObjectId(productId)) {
    fail('id', '找不到商品', ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(productId);
  if (!product) fail('id', '找不到商品', ErrorCode.NOT_FOUND);
  const externalId = String(variantExternalId ?? '').trim();
  const variant = (product.variants || []).find((item) => item.externalId === externalId);
  if (!variant) fail('variantExternalId', '找不到規格', ErrorCode.NOT_FOUND);
  return { product, variant };
}

function storesOf(rows) {
  const quantities = new Map(rows.map((row) => [row.storeId, row.quantity]));
  return listStores().map((store) => ({
    storeId: store.storeId,
    name: store.name,
    quantity: quantities.get(store.storeId) || 0,
  }));
}

async function balancesFor(variantExternalIds) {
  if (!variantExternalIds.length) return [];
  return Inventory.find({ variantExternalId: { $in: variantExternalIds } });
}

export async function getProductStock(productId) {
  if (!mongoose.isValidObjectId(productId)) {
    fail('id', '找不到商品', ErrorCode.NOT_FOUND);
  }
  const product = await Product.findById(productId);
  if (!product) fail('id', '找不到商品', ErrorCode.NOT_FOUND);
  const externalIds = (product.variants || []).map((variant) => variant.externalId);
  const rows = await balancesFor(externalIds);
  return {
    productId: product._id,
    variants: (product.variants || []).map((variant) => ({
      externalId: variant.externalId,
      name: variant.name || '',
      sku: variant.sku || '',
      stores: storesOf(rows.filter((row) => row.variantExternalId === variant.externalId)),
    })),
  };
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

export async function addQuantity(session, { productId, variantExternalId, storeId, delta }) {
  if (delta === 0) {
    const current = await Inventory.findOne({ variantExternalId, storeId }).session(session);
    return current?.quantity || 0;
  }
  if (delta > 0) {
    const updated = await Inventory.findOneAndUpdate(
      { variantExternalId, storeId },
      {
        $inc: { quantity: delta },
        $setOnInsert: { productId, variantExternalId, storeId },
      },
      { upsert: true, new: true, session }
    );
    return updated.quantity;
  }
  const updated = await Inventory.findOneAndUpdate(
    { variantExternalId, storeId, quantity: { $gte: -delta } },
    { $inc: { quantity: delta } },
    { new: true, session }
  );
  if (!updated) fail('quantity', '這間店的庫存不夠', ErrorCode.CONFLICT);
  return updated.quantity;
}

async function variantStock(variantExternalId) {
  const rows = await Inventory.find({ variantExternalId });
  return {
    variantExternalId,
    stores: storesOf(rows),
  };
}

export async function receiveStock({
  productId,
  variantExternalId,
  storeId,
  quantity,
  employeeCode,
  note,
}) {
  const { product, variant } = await requireVariant(productId, variantExternalId);
  const targetStoreId = requireStoreId(storeId, 'storeId');
  const amount = wholeNumber(quantity, 'quantity', 1);
  const movement = {
    variantExternalId: variant.externalId,
    productId: product._id,
    storeId: targetStoreId,
    type: 'inbound',
    quantity: amount,
    employeeCode: cleanEmployeeCode(employeeCode),
    note: cleanNote(note),
  };

  await inTransaction(async (session) => {
    await addQuantity(session, {
      productId: product._id,
      variantExternalId: variant.externalId,
      storeId: targetStoreId,
      delta: amount,
    });
    await StockMovement.create([movement], { session, ordered: true });
  });

  return variantStock(variant.externalId);
}

export async function transferStock({
  productId,
  variantExternalId,
  fromStoreId,
  toStoreId,
  quantity,
  employeeCode,
  note,
}) {
  const { product, variant } = await requireVariant(productId, variantExternalId);
  const sourceId = requireStoreId(fromStoreId, 'fromStoreId');
  const destinationId = requireStoreId(toStoreId, 'toStoreId');
  if (sourceId === destinationId) fail('toStoreId', '調撥的兩間店要不同');
  const amount = wholeNumber(quantity, 'quantity', 1);
  const code = cleanEmployeeCode(employeeCode);
  const text = cleanNote(note);
  const transferId = new mongoose.Types.ObjectId();
  const base = {
    variantExternalId: variant.externalId,
    productId: product._id,
    type: 'transfer',
    transferId,
    employeeCode: code,
    note: text,
  };

  await inTransaction(async (session) => {
    await addQuantity(session, {
      productId: product._id,
      variantExternalId: variant.externalId,
      storeId: sourceId,
      delta: -amount,
    });
    await addQuantity(session, {
      productId: product._id,
      variantExternalId: variant.externalId,
      storeId: destinationId,
      delta: amount,
    });
    await StockMovement.create(
      [
        { ...base, storeId: sourceId, quantity: -amount, counterStoreId: destinationId },
        { ...base, storeId: destinationId, quantity: amount, counterStoreId: sourceId },
      ],
      { session, ordered: true }
    );
  });

  return variantStock(variant.externalId);
}

/** Set the on-hand count at one store. The movement stores the difference. */
export async function adjustStock({
  productId,
  variantExternalId,
  storeId,
  quantity,
  employeeCode,
  note,
}) {
  const { product, variant } = await requireVariant(productId, variantExternalId);
  const targetStoreId = requireStoreId(storeId, 'storeId');
  const counted = wholeNumber(quantity, 'quantity', 0);
  const code = cleanEmployeeCode(employeeCode);
  const text = cleanNote(note);

  await inTransaction(async (session) => {
    const current = await Inventory.findOne({
      variantExternalId: variant.externalId,
      storeId: targetStoreId,
    }).session(session);
    const before = current?.quantity || 0;
    const delta = counted - before;
    if (delta === 0) return;

    if (current) {
      current.quantity = counted;
      current.productId = product._id;
      await current.save({ session });
    } else {
      await Inventory.create(
        [
          {
            variantExternalId: variant.externalId,
            productId: product._id,
            storeId: targetStoreId,
            quantity: counted,
          },
        ],
        { session, ordered: true }
      );
    }
    await StockMovement.create(
      [
        {
          variantExternalId: variant.externalId,
          productId: product._id,
          storeId: targetStoreId,
          type: 'adjust',
          quantity: delta,
          employeeCode: code,
          note: text,
        },
      ],
      { session, ordered: true }
    );
  });

  return variantStock(variant.externalId);
}

/** Decrement stock for a sale. Refuses when the store does not have enough. */
export async function sellStock({
  productId,
  variantExternalId,
  storeId,
  quantity,
  employeeCode,
  note,
}) {
  const { product, variant } = await requireVariant(productId, variantExternalId);
  const targetStoreId = requireStoreId(storeId, 'storeId');
  const amount = wholeNumber(quantity, 'quantity', 1);

  await inTransaction(async (session) => {
    await addQuantity(session, {
      productId: product._id,
      variantExternalId: variant.externalId,
      storeId: targetStoreId,
      delta: -amount,
    });
    await StockMovement.create(
      [
        {
          variantExternalId: variant.externalId,
          productId: product._id,
          storeId: targetStoreId,
          type: 'sale',
          quantity: -amount,
          employeeCode: cleanEmployeeCode(employeeCode),
          note: cleanNote(note),
        },
      ],
      { session, ordered: true }
    );
  });

  return variantStock(variant.externalId);
}
