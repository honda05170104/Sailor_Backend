import User from "../../models/User.js";
import Pet from "../../models/Pet.js";
import Coupon from "../../models/Coupon.js";
import UserCoupon from "../../models/UserCoupon.js";
import ImportedOrder from "../../models/ImportedOrder.js";
import OrderImport from "../../models/OrderImport.js";
import Transaction from "../../models/Transaction.js";
import { getStoreById, listStores } from "../../data/stores.js";
import { isBaseVip, listVips } from "../../data/vips.js";
import { normalizeMobile, parseCustomerField, toNumber } from "../../services/orderImport.js";
import { getTimes } from "./config.service.js";
import AppError from "../../utils/AppError.js";
import { ErrorCode } from "../../constants/codes.js";
import {
  addDays,
  parseYmd,
  ymdFromParts,
  zonedInstant,
  zonedParts,
} from "../../services/globalConfig.js";

function storeShortName(store) {
  const name = String(store?.name || "").trim();
  if (!name) return "分店";
  const dash = name.lastIndexOf("-");
  return dash >= 0 ? name.slice(dash + 1) : name;
}

function emptyTiers(vips) {
  return vips.map((vip) => ({
    id: vip.id,
    name: vip.name,
    slug: vip.slug,
    count: 0,
  }));
}

function memberTotal(tiers) {
  return tiers.reduce((sum, tier) => sum + tier.count, 0);
}

// 有效會員只計算有填電話號碼的帳號，排除只有 LINE、尚未完成註冊的帳號。
const HAS_MOBILE_MATCH = { mobile: { $nin: [null, ""] } };

function orderTime(orderNo, orderDate) {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(
    String(orderNo || "").trim()
  );
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}`;
  }
  return String(orderDate || "").trim();
}

function topOrders(importedOrders, importDateById, limit = 5) {
  return importedOrders
    .map((order) => {
      const customer = parseCustomerField(order.customer);
      const store = getStoreById(order.branch);
      const orderDate = importDateById.get(String(order.import)) || "";
      return {
        id: String(order._id),
        amount: toNumber(order.total),
        storeName: storeShortName(store),
        orderNo: String(order.orderNo || ""),
        orderDate,
        orderedAt: orderTime(order.orderNo, orderDate),
        customerName: customer.name,
        customerMobile: customer.mobile,
        externalOrderId: String(order.externalOrderId || ""),
      };
    })
    .sort((left, right) => {
      if (right.amount !== left.amount) return right.amount - left.amount;
      return String(right.orderNo).localeCompare(String(left.orderNo));
    })
    .slice(0, limit)
    .map((order, index) => ({ ...order, rank: index + 1 }));
}

async function topFrequentCustomers(importedOrders, limit = 5) {
  const byMobile = new Map();

  for (const order of importedOrders) {
    const customer = parseCustomerField(order.customer);
    const mobile = normalizeMobile(customer.mobile);
    if (!mobile) continue;

    const store = getStoreById(order.branch);
    const storeName = storeShortName(store);
    const amount = toNumber(order.total);

    if (!byMobile.has(mobile)) {
      byMobile.set(mobile, {
        customerMobile: mobile,
        customerName: customer.name || "",
        orderCount: 0,
        totalSpend: 0,
        storeName,
      });
    }
    const entry = byMobile.get(mobile);
    entry.orderCount += 1;
    entry.totalSpend += amount;
    if (!entry.customerName && customer.name) entry.customerName = customer.name;
    if (storeName) entry.storeName = storeName;
  }

  const top = [...byMobile.values()]
    .sort((left, right) => {
      if (right.orderCount !== left.orderCount) return right.orderCount - left.orderCount;
      if (right.totalSpend !== left.totalSpend) return right.totalSpend - left.totalSpend;
      return left.customerMobile.localeCompare(right.customerMobile);
    })
    .slice(0, limit)
    .map((item, index) => ({ ...item, rank: index + 1 }));

  if (!top.length) return top;

  const lookupMobiles = [...new Set(top.flatMap((item) => mobileLookupKeys(item.customerMobile)))];
  const users = lookupMobiles.length
    ? await User.find({ mobile: { $in: lookupMobiles } })
        .select("_id displayName mobile")
        .lean()
    : [];

  const userByMobile = new Map();
  for (const user of users) {
    for (const key of mobileLookupKeys(user.mobile)) {
      if (!userByMobile.has(key)) userByMobile.set(key, user);
    }
  }

  return top.map((item) => {
    const matched = userByMobile.get(item.customerMobile);
    return {
      ...item,
      userId: matched ? String(matched._id) : "",
      customerName: matched?.displayName || item.customerName || "",
    };
  });
}

function mobileLookupKeys(mobile) {
  const normalized = normalizeMobile(mobile);
  if (!normalized) return [];
  const keys = [normalized];
  if (normalized.length === 10 && normalized.startsWith("09")) {
    keys.push(normalized.slice(1));
  }
  return keys;
}

async function attachTopOrderMembers(orders) {
  if (!orders.length) return orders;

  const importedIds = orders.map((order) => order.id).filter(Boolean);
  const externalIds = orders.map((order) => order.externalOrderId).filter(Boolean);
  const txnFilter = [];
  if (importedIds.length) txnFilter.push({ importedOrder: { $in: importedIds } });
  if (externalIds.length) txnFilter.push({ externalOrderId: { $in: externalIds } });

  const txns = txnFilter.length
    ? await Transaction.find({
        source: { $ne: "點數兌換" },
        $or: txnFilter,
      })
        .select("user importedOrder externalOrderId")
        .lean()
    : [];

  const txnByImported = new Map();
  const txnByExternal = new Map();
  for (const txn of txns) {
    if (String(txn.externalOrderId || "").startsWith("points-")) continue;
    if (txn.importedOrder) txnByImported.set(String(txn.importedOrder), txn);
    if (txn.externalOrderId) txnByExternal.set(String(txn.externalOrderId), txn);
  }

  const userIds = [
    ...new Set(txns.map((txn) => (txn.user ? String(txn.user) : "")).filter(Boolean)),
  ];
  const mobiles = [
    ...new Set(orders.flatMap((order) => mobileLookupKeys(order.customerMobile))),
  ];
  const userFilter = [];
  if (userIds.length) userFilter.push({ _id: { $in: userIds } });
  if (mobiles.length) userFilter.push({ mobile: { $in: mobiles } });
  const users = userFilter.length
    ? await User.find({ $or: userFilter }).select("_id displayName mobile").lean()
    : [];

  const userById = new Map(users.map((user) => [String(user._id), user]));
  const userByMobile = new Map();
  for (const user of users) {
    for (const key of mobileLookupKeys(user.mobile)) userByMobile.set(key, user);
  }

  return orders.map((order) => {
    const txn =
      txnByImported.get(order.id) || txnByExternal.get(order.externalOrderId);
    const user =
      (txn?.user && userById.get(String(txn.user))) ||
      mobileLookupKeys(order.customerMobile)
        .map((key) => userByMobile.get(key))
        .find(Boolean) ||
      null;
    return {
      ...order,
      userId: user ? String(user._id) : "",
      memberName: user?.displayName || "",
      memberMobile: user?.mobile || "",
    };
  });
}

function requireYmd(value, field) {
  const parts = parseYmd(value);
  if (!parts) {
    throw new AppError(
      { field, message: "日期格式不正確" },
      ErrorCode.BAD_REQUEST
    );
  }
  return parts;
}

function resolveRange(timeZone, from, to) {
  const today = zonedParts(new Date(), timeZone);
  const defaultTo = ymdFromParts(today);
  const defaultFrom = ymdFromParts({ year: today.year, month: today.month, day: 1 });
  const start = requireYmd(from || defaultFrom, "from");
  const end = requireYmd(to || defaultTo, "to");
  const startKey = ymdFromParts(start);
  const endKey = ymdFromParts(end);
  if (startKey > endKey) {
    throw new AppError(
      { field: "from", message: "開始日期不能晚於結束日期" },
      ErrorCode.BAD_REQUEST
    );
  }
  const endExclusive = addDays(end, 1);
  return {
    from: startKey,
    to: endKey,
    fromAt: zonedInstant(timeZone, start.year, start.month, start.day),
    toAt: zonedInstant(timeZone, endExclusive.year, endExclusive.month, endExclusive.day),
  };
}

function buildDailySeries(fromYmd, toYmd, countsByDate) {
  const start = parseYmd(fromYmd);
  const end = parseYmd(toYmd);
  if (!start || !end) return [];
  const series = [];
  let cursor = start;
  while (ymdFromParts(cursor) <= toYmd) {
    const date = ymdFromParts(cursor);
    series.push({
      date,
      count: countsByDate.get(date) || 0,
    });
    cursor = addDays(cursor, 1);
  }
  return series;
}

function buildDailyRevenueSeries(fromYmd, toYmd, statsByDate) {
  const start = parseYmd(fromYmd);
  const end = parseYmd(toYmd);
  if (!start || !end) return [];
  const series = [];
  let cursor = start;
  while (ymdFromParts(cursor) <= toYmd) {
    const date = ymdFromParts(cursor);
    const stat = statsByDate.get(date);
    series.push({
      date,
      revenue: stat ? stat.revenue : 0,
      orders: stat ? stat.orders : 0,
    });
    cursor = addDays(cursor, 1);
  }
  return series;
}

function summarizeDiscounts(importedOrders) {
  let grossAmount = 0;
  let totalDiscount = 0;
  const byName = new Map();

  for (const order of importedOrders) {
    for (const item of order.items || []) {
      const sub = toNumber(item.subtotal);
      if (sub > 0) {
        grossAmount += sub;
      } else if (sub < 0) {
        const abs = Math.abs(sub);
        totalDiscount += abs;
        const name = String(item.name || "").trim() || "其他折扣";
        const entry = byName.get(name) || { name, amount: 0, count: 0 };
        entry.amount += abs;
        entry.count += 1;
        byName.set(name, entry);
      }
    }
  }

  const sorted = [...byName.values()].sort((a, b) => b.amount - a.amount);
  const top = sorted.slice(0, 6);
  const rest = sorted.slice(6);
  if (rest.length) {
    top.push({
      name: "其他折扣",
      amount: rest.reduce((s, r) => s + r.amount, 0),
      count: rest.reduce((s, r) => s + r.count, 0),
    });
  }

  return {
    grossAmount: Math.round(grossAmount),
    totalDiscount: Math.round(totalDiscount),
    discountRate: grossAmount > 0 ? totalDiscount / grossAmount : 0,
    breakdown: top.map((item) => ({
      name: item.name,
      amount: Math.round(item.amount),
      count: item.count,
    })),
  };
}

export async function getDashboard({ from, to } = {}) {
  const times = await getTimes();
  const timeZone = times.timezone || "Asia/Taipei";
  const today = zonedParts(new Date(), timeZone);
  const range = resolveRange(timeZone, from, to);
  const tomorrow = addDays(today, 1);
  const todayRange = {
    fromAt: zonedInstant(timeZone, today.year, today.month, today.day),
    toAt: zonedInstant(timeZone, tomorrow.year, tomorrow.month, tomorrow.day),
  };
  const vips = listVips();
  const stores = listStores({ visible: true });
  const baseVip = vips.find((vip) => isBaseVip(vip)) || vips[0];
  const tierIndex = new Map(vips.map((vip, index) => [vip.id, index]));

  const [importBatches, prevImportBatches] = await Promise.all([
    OrderImport.find({
      orderDate: { $gte: range.from, $lte: range.to },
    }).select("_id orderDate"),
    OrderImport.find({
      orderDate: { $lt: range.from },
    }).select("_id"),
  ]);
  const importDateById = new Map(
    importBatches.map((batch) => [String(batch._id), batch.orderDate || ""])
  );

  const now = new Date();
  const couponTemplates = await Coupon.find({})
    .select("_id name enabled")
    .sort({ createdAt: 1 })
    .lean();
  const [
    memberRows,
    newMemberRows,
    todayMemberRows,
    dailyMemberRows,
    importedOrders,
    prevCustomerOrders,
    unredeemedPointsRows,
    pointTxnRows,
    couponRows,
    totalPets,
    petUserIds,
    petSpeciesRows,
  ] = await Promise.all([
    User.aggregate([
      { $match: HAS_MOBILE_MATCH },
      {
        $group: {
          _id: { store: "$registeredStore", vip: "$vip" },
          count: { $sum: 1 },
        },
      },
    ]),
    User.aggregate([
      {
        $match: {
          createdAt: { $gte: range.fromAt, $lt: range.toAt },
          mobile: { $nin: [null, ""] },
        },
      },
      { $group: { _id: "$registeredStore", count: { $sum: 1 } } },
    ]),
    User.aggregate([
      {
        $match: {
          createdAt: { $gte: todayRange.fromAt, $lt: todayRange.toAt },
          mobile: { $nin: [null, ""] },
        },
      },
      { $group: { _id: "$registeredStore", count: { $sum: 1 } } },
    ]),
    User.aggregate([
      {
        $match: {
          createdAt: { $gte: range.fromAt, $lt: range.toAt },
          mobile: { $nin: [null, ""] },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$createdAt",
              timezone: timeZone,
            },
          },
          count: { $sum: 1 },
        },
      },
    ]),
    ImportedOrder.aggregate([
      { $match: { import: { $in: importBatches.map((batch) => batch._id) } } },
      {
        $project: {
          branch: 1,
          import: 1,
          externalOrderId: 1,
          orderNo: {
            $ifNull: [
              { $arrayElemAt: ["$rows.訂單編號", 0] },
              { $arrayElemAt: ["$rows.orderNo", 0] },
            ],
          },
          customer: {
            $ifNull: [
              { $arrayElemAt: ["$rows.客戶", 0] },
              { $arrayElemAt: ["$rows.customer", 0] },
            ],
          },
          total: {
            $ifNull: [
              { $arrayElemAt: ["$rows.總金額", 0] },
              { $arrayElemAt: ["$rows.totalAmount", 0] },
            ],
          },
          items: {
            $map: {
              input: { $ifNull: ["$rows", []] },
              as: "row",
              in: {
                name: { $ifNull: ["$$row.品名", "$$row.name"] },
                subtotal: { $ifNull: ["$$row.小計", "$$row.subtotal"] },
              },
            },
          },
        },
      },
    ]),
    prevImportBatches.length
      ? ImportedOrder.aggregate([
          { $match: { import: { $in: prevImportBatches.map((batch) => batch._id) } } },
          {
            $project: {
              customer: {
                $ifNull: [
                  { $arrayElemAt: ["$rows.客戶", 0] },
                  { $arrayElemAt: ["$rows.customer", 0] },
                ],
              },
            },
          },
        ])
      : Promise.resolve([]),
    User.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: { $max: [0, { $ifNull: ["$storedCredit", 0] }] } },
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          source: { $in: ["點數回饋", "點數兌換", "後台調整"] },
          $expr: {
            $and: [
              { $gte: [{ $ifNull: ["$orderedAt", "$createdAt"] }, range.fromAt] },
              { $lt: [{ $ifNull: ["$orderedAt", "$createdAt"] }, range.toAt] },
            ],
          },
        },
      },
      {
        $group: {
          _id: {
            source: "$source",
            sign: { $cond: [{ $gte: ["$totalAmount", 0] }, "pos", "neg"] },
          },
          total: { $sum: "$totalAmount" },
          count: { $sum: 1 },
        },
      },
    ]),
    UserCoupon.aggregate([
      {
        $group: {
          _id: {
            coupon: "$coupon",
            name: { $ifNull: ["$name", "未命名優惠券"] },
            promotionName: { $ifNull: ["$promotionName", ""] },
          },
          totalIssued: { $sum: 1 },
          totalUsed: {
            $sum: { $cond: [{ $eq: ["$status", "used"] }, 1, 0] },
          },
          available: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "available"] },
                    {
                      $or: [
                        { $eq: ["$expiresAt", null] },
                        { $gt: ["$expiresAt", now] },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          monthIssued: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: [{ $ifNull: ["$issuedAt", "$createdAt"] }, range.fromAt] },
                    { $lt: [{ $ifNull: ["$issuedAt", "$createdAt"] }, range.toAt] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          monthUsed: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "used"] },
                    { $gte: ["$usedAt", range.fromAt] },
                    { $lt: ["$usedAt", range.toAt] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      { $sort: { totalIssued: -1 } },
    ]),
    Pet.countDocuments({}),
    Pet.distinct("user"),
    Pet.aggregate([
      { $group: { _id: { $ifNull: ["$species", "未分類"] }, count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
    ]),
  ]);

  const salesByBranch = new Map();
  const revenueByDate = new Map();
  for (const order of importedOrders) {
    const branchId = String(order.branch);
    const amount = toNumber(order.total);
    salesByBranch.set(branchId, (salesByBranch.get(branchId) || 0) + amount);

    const orderDate = importDateById.get(String(order.import)) || "";
    if (orderDate) {
      const stat = revenueByDate.get(orderDate) || { revenue: 0, orders: 0 };
      stat.revenue += amount;
      stat.orders += 1;
      revenueByDate.set(orderDate, stat);
    }
  }

  const newMembersByStore = new Map(
    newMemberRows.map((row) => [row._id ?? null, Number(row.count) || 0])
  );
  const todayMembersByStore = new Map(
    todayMemberRows.map((row) => [row._id ?? null, Number(row.count) || 0])
  );

  const storeCards = stores.map((store) => ({
    id: store.id,
    storeId: store.storeId,
    name: storeShortName(store),
    revenue: salesByBranch.get(String(store.id)) || 0,
    newMembers: newMembersByStore.get(store.storeId) || 0,
    todayNewMembers: todayMembersByStore.get(store.storeId) || 0,
    tiers: emptyTiers(vips),
  }));
  const cardByStoreId = new Map(storeCards.map((card) => [card.storeId, card]));
  const totalTiers = emptyTiers(vips);
  let unassignedMembers = 0;
  let newMembers = 0;
  let unassignedNewMembers = 0;
  let todayNewMembers = 0;
  let unassignedTodayNewMembers = 0;

  for (const row of memberRows) {
    const count = Number(row.count) || 0;
    const vipId = row._id?.vip ? String(row._id.vip) : "";
    const index = tierIndex.has(vipId) ? tierIndex.get(vipId) : tierIndex.get(baseVip?.id);
    if (index == null || index < 0) continue;
    totalTiers[index].count += count;
    const card = cardByStoreId.get(row._id?.store);
    if (card) card.tiers[index].count += count;
    else unassignedMembers += count;
  }

  for (const [storeId, count] of newMembersByStore) {
    newMembers += count;
    if (!cardByStoreId.has(storeId)) unassignedNewMembers += count;
  }

  for (const [storeId, count] of todayMembersByStore) {
    todayNewMembers += count;
    if (!cardByStoreId.has(storeId)) unassignedTodayNewMembers += count;
  }

  const dailyCountsByDate = new Map(
    dailyMemberRows.map((row) => [String(row._id || ""), Number(row.count) || 0])
  );
  const dailyNewMembers = buildDailySeries(range.from, range.to, dailyCountsByDate);
  const dailyRevenue = buildDailyRevenueSeries(range.from, range.to, revenueByDate);

  const pointsSummary = {
    unredeemedTotal: Math.round(Number(unredeemedPointsRows[0]?.total) || 0),
    issued: 0,
    redeemed: 0,
    manualAdded: 0,
    manualDeducted: 0,
  };
  for (const row of pointTxnRows) {
    const src = row._id?.source;
    const val = Number(row.total) || 0;
    if (src === "點數回饋" && val > 0) pointsSummary.issued += val;
    else if (src === "點數兌換" && val < 0) pointsSummary.redeemed += Math.abs(val);
    else if (src === "後台調整" && val > 0) pointsSummary.manualAdded += val;
    else if (src === "後台調整" && val < 0) pointsSummary.manualDeducted += Math.abs(val);
  }
  const discountSummary = summarizeDiscounts(importedOrders);

  // Coupon analytics only cover templates that exist on the coupons page.
  // Legacy snapshot names merge into the current template by coupon id;
  // gold/black birthday coupons merge into their tier upgrade coupon.
  const templateById = new Map(
    couponTemplates.map((template) => [String(template._id), template])
  );
  const enabledTemplates = couponTemplates.filter((template) => template.enabled !== false);
  const findTemplateByPrefix = (prefix) =>
    enabledTemplates.find((template) => String(template.name || "").startsWith(prefix)) ||
    couponTemplates.find((template) => String(template.name || "").startsWith(prefix)) ||
    null;
  const resolveCouponTemplate = (row) => {
    const hint = `${row._id?.promotionName || ""} ${row._id?.name || ""}`;
    if (/金卡生日禮/.test(hint)) return findTemplateByPrefix("金卡生日禮");
    if (/黑卡生日禮/.test(hint)) return findTemplateByPrefix("黑卡生日禮");

    const direct = row._id?.coupon ? templateById.get(String(row._id.coupon)) : null;
    if (direct) return direct;

    if (/金卡/.test(hint)) return findTemplateByPrefix("金卡升等禮");
    if (/黑卡/.test(hint)) return findTemplateByPrefix("黑卡升等禮");
    if (/入會禮/.test(hint)) return findTemplateByPrefix("入會禮");
    if (/寵物/.test(hint)) return findTemplateByPrefix("寵物生日禮");
    return null;
  };

  const couponItemByName = new Map();
  const ensureCouponItem = (template) => {
    const name = String(template.name || "").trim() || "未命名優惠券";
    if (!couponItemByName.has(name)) {
      couponItemByName.set(name, {
        name,
        totalIssued: 0,
        totalUsed: 0,
        available: 0,
        monthIssued: 0,
        monthUsed: 0,
        usedRate: 0,
      });
    }
    return couponItemByName.get(name);
  };
  for (const template of enabledTemplates) {
    ensureCouponItem(template);
  }
  for (const row of couponRows) {
    const template = resolveCouponTemplate(row);
    if (!template) continue;
    const item = ensureCouponItem(template);
    item.totalIssued += Number(row.totalIssued) || 0;
    item.totalUsed += Number(row.totalUsed) || 0;
    item.available += Number(row.available) || 0;
    item.monthIssued += Number(row.monthIssued) || 0;
    item.monthUsed += Number(row.monthUsed) || 0;
  }
  const couponItems = [...couponItemByName.values()]
    .map((item) => ({
      ...item,
      usedRate: item.totalIssued > 0 ? item.totalUsed / item.totalIssued : 0,
    }))
    .sort((a, b) => b.totalIssued - a.totalIssued || a.name.localeCompare(b.name));
  const couponMonthIssued = couponItems.reduce((s, r) => s + r.monthIssued, 0);
  const couponMonthUsed = couponItems.reduce((s, r) => s + r.monthUsed, 0);
  const couponAvailable = couponItems.reduce((s, r) => s + r.available, 0);
  const couponSummary = {
    monthIssued: couponMonthIssued,
    monthUsed: couponMonthUsed,
    monthUsedRate: couponMonthIssued > 0 ? couponMonthUsed / couponMonthIssued : 0,
    available: couponAvailable,
    items: couponItems,
  };

  let totalRevenue = 0;
  for (const amount of salesByBranch.values()) totalRevenue += amount;

  const prevMobiles = new Set();
  for (const order of prevCustomerOrders) {
    const mobile = normalizeMobile(parseCustomerField(order.customer).mobile);
    if (mobile) prevMobiles.add(mobile);
  }
  const newCustomerMobiles = new Set();
  const returningCustomerMobiles = new Set();
  let newCustomerOrders = 0;
  let newCustomerRevenue = 0;
  let returningCustomerOrders = 0;
  let returningCustomerRevenue = 0;
  let walkInOrders = 0;
  let walkInRevenue = 0;

  for (const order of importedOrders) {
    const mobile = normalizeMobile(parseCustomerField(order.customer).mobile);
    const amount = toNumber(order.total);
    if (!mobile) {
      walkInOrders += 1;
      walkInRevenue += amount;
    } else if (prevMobiles.has(mobile)) {
      returningCustomerMobiles.add(mobile);
      returningCustomerOrders += 1;
      returningCustomerRevenue += amount;
    } else {
      newCustomerMobiles.add(mobile);
      newCustomerOrders += 1;
      newCustomerRevenue += amount;
    }
  }

  const newCount = newCustomerMobiles.size;
  const returningCount = returningCustomerMobiles.size;
  const totalIdentifiedMembers = newCount + returningCount;
  const memberRevenue = newCustomerRevenue + returningCustomerRevenue;
  const grandRevenue = memberRevenue + walkInRevenue;
  const customerMix = {
    totalMembers: totalIdentifiedMembers,
    newCustomer: {
      count: newCount,
      memberShare: totalIdentifiedMembers > 0 ? newCount / totalIdentifiedMembers : 0,
      orders: newCustomerOrders,
      revenue: Math.round(newCustomerRevenue),
      memberRevenueShare: memberRevenue > 0 ? newCustomerRevenue / memberRevenue : 0,
      totalRevenueShare: grandRevenue > 0 ? newCustomerRevenue / grandRevenue : 0,
      avgOrderValue: newCustomerOrders > 0 ? Math.round(newCustomerRevenue / newCustomerOrders) : 0,
    },
    returningCustomer: {
      count: returningCount,
      memberShare: totalIdentifiedMembers > 0 ? returningCount / totalIdentifiedMembers : 0,
      orders: returningCustomerOrders,
      revenue: Math.round(returningCustomerRevenue),
      memberRevenueShare: memberRevenue > 0 ? returningCustomerRevenue / memberRevenue : 0,
      totalRevenueShare: grandRevenue > 0 ? returningCustomerRevenue / grandRevenue : 0,
      avgOrderValue:
        returningCustomerOrders > 0
          ? Math.round(returningCustomerRevenue / returningCustomerOrders)
          : 0,
    },
    walkIn: {
      orders: walkInOrders,
      revenue: Math.round(walkInRevenue),
      totalRevenueShare: grandRevenue > 0 ? walkInRevenue / grandRevenue : 0,
      avgOrderValue: walkInOrders > 0 ? Math.round(walkInRevenue / walkInOrders) : 0,
    },
  };

  return {
    date: ymdFromParts(today),
    from: range.from,
    to: range.to,
    timezone: timeZone,
    total: {
      name: "全部",
      revenue: totalRevenue,
      tiers: totalTiers,
      memberTotal: memberTotal(totalTiers),
      newMembers,
      todayNewMembers,
      unassignedMembers,
      unassignedNewMembers,
      unassignedTodayNewMembers,
      petMembers: petUserIds.length,
      totalPets,
    },
    dailyNewMembers,
    dailyRevenue,
    customerMix,
    pointsSummary,
    discountSummary,
    couponSummary,
    petSummary: {
      memberCount: petUserIds.length,
      totalPets,
      speciesBreakdown: petSpeciesRows.map((row) => ({
        species: String(row._id || "未分類").trim() || "未分類",
        count: Number(row.count) || 0,
      })),
    },
    stores: storeCards.map((card) => ({
      id: card.id,
      storeId: card.storeId,
      name: card.name,
      revenue: card.revenue,
      tiers: card.tiers,
      memberTotal: memberTotal(card.tiers),
      newMembers: card.newMembers,
      todayNewMembers: card.todayNewMembers,
    })),
    topOrders: await attachTopOrderMembers(topOrders(importedOrders, importDateById)),
    topFrequentCustomers: await topFrequentCustomers(importedOrders),
  };
}
