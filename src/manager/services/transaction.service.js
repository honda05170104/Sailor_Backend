import mongoose from 'mongoose';
import User from '../../models/User.js';
import Transaction from '../../models/Transaction.js';
import ImportedOrder from '../../models/ImportedOrder.js';
import OrderImport from '../../models/OrderImport.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { PosItem, isPosItem } from '../../constants/posItems.js';
import {
  csvToObjects,
  normalizeMobile,
  parseCustomerField,
  parseImportFile,
  toNumber,
} from '../../services/orderImport.js';
import { defaultVip, getLifetimeSpend } from '../../services/vip.js';
import { redeemPosOrderGifts } from './promotion.service.js';
import { requireStore } from '../../data/stores.js';
import {
  DEFAULT_TRANSACTION_ORDER_STATUS,
  normalizeOrderStatus,
  generateTxnNo,
  resolveOrderedAt,
  saleAt,
} from '../../services/transactions.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isVoidedStatus(value) {
  return String(value || '').trim() === '作廢';
}

function parseOrderDate(value) {
  const date = String(value || '').trim();
  if (!DATE_RE.test(date)) return '';
  const start = new Date(`${date}T00:00:00+08:00`);
  if (Number.isNaN(start.getTime())) return '';
  return date;
}

function storeShortName(store) {
  const name = String(store?.name || '').trim();
  if (!name) return '這間店';
  const dash = name.lastIndexOf('-');
  return dash >= 0 ? name.slice(dash + 1) : name;
}

function duplicateImportMessage(store, orderDate) {
  return `${storeShortName(store)} ${orderDate} 已經有匯入紀錄，不能再匯入`;
}

function cell(row, ...keys) {
  for (const key of keys) {
    if (row[key] != null && String(row[key]).trim() !== '') {
      return String(row[key]).trim();
    }
  }
  return '';
}

function groupOrders(rows) {
  const orders = new Map();

  for (const row of rows) {
    const externalOrderId = cell(row, '訂單ID', 'externalOrderId', 'orderId');
    const orderNo = cell(row, '訂單編號', 'orderNo');
    const key = externalOrderId || orderNo;
    if (!key) continue;

    const rawOrderStatus = cell(row, '訂單狀態', 'orderStatus');

    if (!orders.has(key)) {
      const customer = parseCustomerField(cell(row, '客戶', 'customer'));
      orders.set(key, {
        pickupNo: cell(row, '取單號碼', 'pickupNo'),
        orderNo,
        customerName: customer.name,
        customerMobile: customer.mobile,
        source: cell(row, '訂單來源', 'source'),
        orderStatus: normalizeOrderStatus(rawOrderStatus),
        rawOrderStatus,
        paymentStatus: cell(row, '付款狀態', 'paymentStatus'),
        shippingStatus: cell(row, '出貨狀態', 'shippingStatus'),
        tags: cell(row, '標籤', 'tags'),
        paymentMethod: cell(row, '付款方式', 'paymentMethod'),
        totalAmount: toNumber(cell(row, '總金額', 'totalAmount')),
        invoice: cell(row, '發票', 'invoice'),
        staff: cell(row, '人員', 'staff'),
        note: cell(row, '備註', 'note'),
        externalOrderId: externalOrderId || orderNo,
        items: [],
        rows: [],
      });
    }

    const grouped = orders.get(key);
    if (isVoidedStatus(rawOrderStatus)) grouped.rawOrderStatus = '作廢';
    grouped.rows.push(row);
    grouped.items.push({
      name: cell(row, '品名', 'name'),
      sku: cell(row, '貨號', 'sku'),
      barcode: cell(row, '條碼', 'barcode'),
      unitPrice: toNumber(cell(row, '售價', 'unitPrice')),
      quantity: toNumber(cell(row, '數量', 'quantity')),
      subtotal: toNumber(cell(row, '小計', 'subtotal')),
    });
  }

  return [...orders.values()];
}

/** Rewrite lifetime spend from transactions. Does not change VIP or coupons. */
async function refreshImportedSpend(userIds) {
  for (const id of userIds) {
    const totalSpend = await getLifetimeSpend(id);
    await User.updateOne({ _id: id }, { $set: { totalSpend } });
  }
}

function addToMobileIndex(index, user) {
  const mobile = normalizeMobile(user.mobile);
  if (mobile.length < 9) return;

  index.set(mobile, user);
  if (mobile.length === 10 && mobile.startsWith('09')) {
    index.set(mobile.slice(1), user);
  }
}

function buildMobileIndex(users) {
  const index = new Map();
  for (const user of users) addToMobileIndex(index, user);
  return index;
}

async function saveImportedOrder(branchId, order, importId) {
  try {
    const doc = await ImportedOrder.create({
      import: importId,
      branch: branchId,
      externalOrderId: order.externalOrderId,
      rows: order.rows,
    });
    return { doc, isNew: true };
  } catch (error) {
    if (error?.code !== 11000) throw error;

    const doc = await ImportedOrder.findOne({
      branch: branchId,
      externalOrderId: order.externalOrderId,
    });
    if (!doc) throw error;
    return { doc, isNew: false };
  }
}

/** Signed point change from POS「點數折扣」lines. Negative deducts, positive adds. */
function pointDiscountDelta(items) {
  let delta = 0;
  for (const item of items || []) {
    if (!isPosItem(item, PosItem.POINT_DISCOUNT)) continue;
    const subtotal = Number(item.subtotal);
    if (Number.isFinite(subtotal)) {
      delta += subtotal;
      continue;
    }
    delta += (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
  }
  return delta;
}

/**
 * Apply「點數折扣」onto the member's points once for a newly imported order.
 * A second import of the same order does not call this.
 */
async function applyImportedPointDiscount(user, order, branchId, saleTime) {
  const delta = pointDiscountDelta(order.items);
  if (!delta) return null;

  const marker = `points-${order.externalOrderId}`;
  const already = await Transaction.findOne({
    user: user._id,
    externalOrderId: marker,
  });
  if (already) return null;

  const before = Math.max(0, Number(user.storedCredit) || 0);
  const next = Math.max(0, before + delta);
  const applied = next - before;
  if (!applied) return null;

  user.storedCredit = next;
  await user.save();

  const signed = applied > 0 ? `+${applied}` : String(applied);
  const orderRef = order.orderNo || order.externalOrderId || '';
  const short =
    applied === delta ? '' : `，點數不足（訂單 ${delta}）`;
  const now = new Date();

  try {
    return await Transaction.create({
      user: user._id,
      branch: branchId,
      txnNo: generateTxnNo(now),
      orderNo: order.orderNo || '',
      customerName: user.displayName || order.customerName || '',
      customerMobile: user.mobile || order.customerMobile || '',
      source: '點數兌換',
      orderStatus: DEFAULT_TRANSACTION_ORDER_STATUS,
      staff: order.staff || '',
      note: `點數 ${signed}（${before} → ${next}）訂單 ${orderRef} 點數折扣${short}`,
      externalOrderId: marker,
      items: [
        {
          name: applied > 0 ? '點數增加' : '點數扣除',
          quantity: 1,
          unitPrice: applied,
          subtotal: applied,
        },
      ],
      totalAmount: applied,
      importedAt: now,
      orderedAt: saleTime,
      cashbackAt: now,
      cashbackPoints: 0,
    });
  } catch (error) {
    user.storedCredit = before;
    await user.save();
    if (error?.code === 11000) return null;
    throw error;
  }
}

async function findOrCreateUser(order, mobileIndex, registeredStore = null) {
  const user =
    mobileIndex.get(order.customerMobile) ||
    mobileIndex.get(order.customerMobile.replace(/^0/, ''));

  if (user) return { user, created: false };

  try {
    const created = await User.create({
      displayName: order.customerName || '',
      mobile: order.customerMobile,
      vip: (await defaultVip())._id,
      registeredStore,
    });
    addToMobileIndex(mobileIndex, created);
    return { user: created, created: true };
  } catch (error) {
    if (error?.code !== 11000) throw error;

    const existing = await User.findOne({ mobile: order.customerMobile });
    if (!existing) throw error;
    addToMobileIndex(mobileIndex, existing);
    return { user: existing, created: false };
  }
}

export async function importOrderExport({
  csv,
  rows,
  branchId,
  file,
  orderDate: rawOrderDate,
} = {}) {
  const id = String(branchId || '').trim();
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'branchId', message: '請選擇分店' },
      ErrorCode.BAD_REQUEST
    );
  }

  const orderDate = parseOrderDate(rawOrderDate);
  if (!orderDate) {
    throw new AppError(
      { field: 'orderDate', message: '請選擇交易日期' },
      ErrorCode.BAD_REQUEST
    );
  }

  const branch = requireStore(id);
  if (!branch) {
    throw new AppError(
      { field: 'branchId', message: '找不到分店' },
      ErrorCode.NOT_FOUND
    );
  }

  const existingImport = await OrderImport.exists({
    branch: branch._id,
    orderDate,
  });
  if (existingImport) {
    throw new AppError(
      { field: 'orderDate', message: duplicateImportMessage(branch, orderDate) },
      ErrorCode.CONFLICT
    );
  }

  let records = Array.isArray(rows) && rows.length ? rows : null;
  if (!records && file) {
    records = parseImportFile(file);
  }
  if (!records && csv) {
    records = csvToObjects(csv);
  }
  if (!records) records = [];

  if (!records.length) {
    throw new AppError(
      { field: 'file', message: '檔案是空的或格式不正確' },
      ErrorCode.BAD_REQUEST
    );
  }

  const users = await User.find({ mobile: { $nin: [null, ''] } });
  const mobileIndex = buildMobileIndex(users);
  const orders = groupOrders(records);

  const summary = {
    totalOrders: orders.length,
    imported: 0,
    createdUsers: 0,
    skippedNoMobile: 0,
    skippedDuplicate: 0,
    skippedVoided: 0,
  };

  let batch;
  try {
    batch = await OrderImport.create({
      branch: branch._id,
      orderDate,
      totalOrders: orders.length,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(
        { field: 'orderDate', message: duplicateImportMessage(branch, orderDate) },
        ErrorCode.CONFLICT
      );
    }
    throw error;
  }
  const spendUserIds = new Set();

  try {
    for (const order of orders) {
      if (isVoidedStatus(order.rawOrderStatus)) {
        summary.skippedVoided += 1;
        continue;
      }

      const { doc: imported, isNew } = await saveImportedOrder(
        branch._id,
        order,
        batch._id
      );

      if (!order.customerMobile) {
        summary[isNew ? 'skippedNoMobile' : 'skippedDuplicate'] += 1;
        continue;
      }

      if (!isNew) {
        const existingTxn = await Transaction.findOne({
          branch: branch._id,
          externalOrderId: order.externalOrderId,
        });
        if (existingTxn) {
          if (!existingTxn.importedOrder) {
            existingTxn.importedOrder = imported._id;
            await existingTxn.save();
          }
          const owner = await User.findById(existingTxn.user);
          if (owner) {
            await redeemPosOrderGifts(owner, existingTxn, saleAt(existingTxn));
          }
          summary.skippedDuplicate += 1;
          continue;
        }
      }

      const { user, created } = await findOrCreateUser(
        order,
        mobileIndex,
        branch.storeId
      );
      if (created) summary.createdUsers += 1;

      const transactionFields = { ...order };
      delete transactionFields.rows;
      delete transactionFields.rawOrderStatus;

      try {
        // VIP tier and upgrade coupons stay on the daily jobs.
        const importedAt = new Date();
        const txn = await Transaction.create({
          ...transactionFields,
          txnNo: generateTxnNo(),
          user: user._id,
          branch: branch._id,
          importedOrder: imported._id,
          importedAt,
          orderedAt: resolveOrderedAt(transactionFields.orderNo, importedAt),
        });
        await applyImportedPointDiscount(user, order, branch._id, saleAt(txn));
        await redeemPosOrderGifts(user, txn, saleAt(txn));
        spendUserIds.add(String(user._id));
        summary.imported += 1;
      } catch (error) {
        if (error?.code === 11000) {
          const existingTxn = await Transaction.findOne({
            branch: branch._id,
            externalOrderId: order.externalOrderId,
          });
          await Transaction.updateOne(
            {
              branch: branch._id,
              externalOrderId: order.externalOrderId,
              importedOrder: null,
            },
            { $set: { importedOrder: imported._id } }
          );
          if (existingTxn) {
            const owner = await User.findById(existingTxn.user);
            if (owner) {
              await redeemPosOrderGifts(owner, existingTxn, saleAt(existingTxn));
            }
          }
          summary.skippedDuplicate += 1;
          continue;
        }
        throw error;
      }
    }

    Object.assign(batch, summary);
    return {
      ...summary,
      import: batch.toSafeJSON(),
    };
  } finally {
    await OrderImport.updateOne(
      { _id: batch._id },
      {
        $set: {
          totalOrders: summary.totalOrders,
          imported: summary.imported,
          skippedNoMobile: summary.skippedNoMobile,
          skippedDuplicate: summary.skippedDuplicate,
          skippedVoided: summary.skippedVoided,
        },
      }
    );
    await refreshImportedSpend(spendUserIds);
  }
}
