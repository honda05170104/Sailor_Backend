import mongoose from 'mongoose';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import ImportedOrder from '../../models/ImportedOrder.js';
import OrderImport from '../../models/OrderImport.js';
import Transaction from '../../models/Transaction.js';
import User from '../../models/User.js';
import { requireStore } from '../../data/stores.js';
import { getLifetimeSpend } from '../../services/vip.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseOrderDate(value) {
  const date = String(value || '').trim();
  if (!DATE_RE.test(date)) return '';
  const start = new Date(`${date}T00:00:00+08:00`);
  if (Number.isNaN(start.getTime())) return '';
  return date;
}

function branchFilter(branchId) {
  if (!branchId) return {};
  const branch = requireStore(branchId);
  if (!branch) {
    throw new AppError(
      { field: 'branchId', message: '找不到分店' },
      ErrorCode.NOT_FOUND
    );
  }
  return { branch: branch._id };
}

export async function listOrderImports({ branchId, date } = {}) {
  const filter = branchFilter(branchId);

  if (date) {
    const orderDate = parseOrderDate(date);
    if (!orderDate) {
      throw new AppError(
        { field: 'date', message: '日期格式不正確' },
        ErrorCode.BAD_REQUEST
      );
    }
    filter.orderDate = orderDate;
  }

  const orderImports = await OrderImport.find(filter).sort({
    orderDate: -1,
    createdAt: -1,
  });
  return {
    orderImports: orderImports.map((doc) => doc.toSafeJSON()),
  };
}

function saleDatePrefix(orderDate) {
  const prefix = String(orderDate || '').replace(/-/g, '');
  return /^\d{8}$/.test(prefix) ? prefix : '';
}

/** Orders in this file, plus same-store orders whose POS number is this business day. */
async function ordersForImport(orderImport) {
  const linked = await ImportedOrder.find({ import: orderImport._id });
  const prefix = saleDatePrefix(orderImport.orderDate);
  if (!prefix) return linked;

  const bySaleDate = await ImportedOrder.find({
    branch: orderImport.branch,
    'rows.0.訂單編號': new RegExp(`^${prefix}-`),
  });

  const seen = new Set(linked.map((doc) => String(doc._id)));
  for (const doc of bySaleDate) {
    if (seen.has(String(doc._id))) continue;
    linked.push(doc);
  }
  return linked;
}

export async function getOrderImport(id) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到匯入紀錄' },
      ErrorCode.NOT_FOUND
    );
  }

  const orderImport = await OrderImport.findById(id);
  if (!orderImport) {
    throw new AppError(
      { field: 'id', message: '找不到匯入紀錄' },
      ErrorCode.NOT_FOUND
    );
  }

  const importedOrders = await ordersForImport(orderImport);
  importedOrders.sort((a, b) => {
    const left = String(a.rows?.[0]?.['訂單編號'] || '');
    const right = String(b.rows?.[0]?.['訂單編號'] || '');
    return right.localeCompare(left);
  });

  return {
    orderImport: orderImport.toSafeJSON(),
    importedOrders: importedOrders.map((doc) => doc.toSafeJSON()),
  };
}

function isPointTransaction(txn) {
  const marker = String(txn?.externalOrderId || '');
  return txn?.source === '點數兌換' || marker.startsWith('points-');
}

async function undoStoredCredit(txns) {
  const deltaByUser = new Map();
  for (const txn of txns) {
    if (!txn.user) continue;
    let delta = Number(txn.cashbackPoints) || 0;
    if (isPointTransaction(txn)) delta += Number(txn.totalAmount) || 0;
    if (!delta) continue;
    const key = String(txn.user);
    deltaByUser.set(key, (deltaByUser.get(key) || 0) + delta);
  }

  for (const [id, delta] of deltaByUser) {
    const user = await User.findById(id);
    if (!user) continue;
    user.storedCredit = Math.max(0, (Number(user.storedCredit) || 0) - delta);
    await user.save();
  }
}

async function refreshSpend(userIds) {
  for (const id of userIds) {
    if (!mongoose.isValidObjectId(id)) continue;
    const totalSpend = await getLifetimeSpend(id);
    await User.updateOne({ _id: id }, { $set: { totalSpend } });
  }
}

function ordersOwnedByImport(orderImport, importedOrders) {
  const id = String(orderImport._id);
  return importedOrders.filter((doc) => {
    const owner = doc.import ? String(doc.import) : '';
    return !owner || owner === id;
  });
}

async function transactionsForImport(orderImport, importedOrders) {
  const importedIds = importedOrders.map((doc) => doc._id);
  const externalIds = importedOrders
    .map((doc) => String(doc.externalOrderId || '').trim())
    .filter(Boolean);
  const or = [];
  if (importedIds.length) or.push({ importedOrder: { $in: importedIds } });
  if (externalIds.length) {
    or.push({
      branch: orderImport.branch,
      externalOrderId: { $in: externalIds },
    });
    or.push({
      externalOrderId: { $in: externalIds.map((id) => `points-${id}`) },
    });
  }
  if (!or.length) return [];
  return Transaction.find({ $or: or });
}

/** Remove one import, the orders it stored, and the transactions it created. */
export async function removeOrderImport(id) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到匯入紀錄' },
      ErrorCode.NOT_FOUND
    );
  }

  const orderImport = await OrderImport.findById(id);
  if (!orderImport) {
    throw new AppError(
      { field: 'id', message: '找不到匯入紀錄' },
      ErrorCode.NOT_FOUND
    );
  }

  const importedOrders = ordersOwnedByImport(
    orderImport,
    await ordersForImport(orderImport)
  );
  const txns = await transactionsForImport(orderImport, importedOrders);
  const userIds = new Set(
    txns.map((txn) => String(txn.user || '')).filter(Boolean)
  );

  await undoStoredCredit(txns);
  if (txns.length) {
    await Transaction.deleteMany({ _id: { $in: txns.map((txn) => txn._id) } });
  }
  if (importedOrders.length) {
    await ImportedOrder.deleteMany({
      _id: { $in: importedOrders.map((doc) => doc._id) },
    });
  }
  await orderImport.deleteOne();
  await refreshSpend(userIds);

  return { id: orderImport._id };
}
