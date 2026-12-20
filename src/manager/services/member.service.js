import User, { GENDERS } from "../../models/User.js";
import Pet from "../../models/Pet.js";
import Transaction from "../../models/Transaction.js";
import AppError from "../../utils/AppError.js";
import { ErrorCode } from "../../constants/codes.js";
import mongoose from "mongoose";
import { applyTagIds } from "../../services/tags.js";
import { normalizeMobile } from "../../services/orderImport.js";
import { listUserCoupons } from "./coupon.service.js";
import { listUserPets } from "../../user/services/pet.service.js";
import { requireStore, defaultStore, getStoreById } from "../../data/stores.js";
import { requireVip, isBaseVip, getVipById, getVipBySlug } from "../../data/vips.js";
import {
  getLifetimeSpend,
  NON_SPEND_TRANSACTION_SOURCES,
} from "../../services/vip.js";
import { zonedInstant, zonedParts } from "../../services/globalConfig.js";
import {
  DEFAULT_TRANSACTION_ORDER_STATUS,
  generateTxnNo,
} from "../../services/transactions.js";

function populateUser(query) {
  return query.populate("tags");
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function memberSearchFilter(q) {
  const keyword = String(q || "").trim();
  if (!keyword) return {};

  const clauses = [
    { displayName: { $regex: escapeRegex(keyword), $options: "i" } },
    { mobile: { $regex: escapeRegex(keyword) } },
  ];

  const digits = normalizeMobile(keyword) || keyword.replace(/\D/g, "");
  if (digits && digits !== keyword) {
    clauses.push({ mobile: { $regex: escapeRegex(digits) } });
  }

  return { $or: clauses };
}

function lineStatusFilter(line) {
  const status = String(line || "")
    .trim()
    .toLowerCase();
  if (status === "linked") {
    return { lineUserId: { $exists: true, $nin: [null, ""] } };
  }
  if (status === "unlinked") {
    return {
      $or: [
        { lineUserId: { $exists: false } },
        { lineUserId: null },
        { lineUserId: "" },
      ],
    };
  }
  return {};
}

function vipStatusFilter(vip) {
  const raw = String(vip || "").trim();
  if (!raw) return {};

  const found = getVipBySlug(raw) || getVipById(raw);
  if (!found) {
    throw new AppError(
      { field: "vip", message: "會員等級不存在" },
      ErrorCode.BAD_REQUEST,
    );
  }

  if (isBaseVip(found)) {
    return {
      $or: [{ vip: found.id }, { vip: null }, { vip: { $exists: false } }],
    };
  }

  return { vip: found.id };
}

function storeFilter(store) {
  const raw = String(store || "").trim();
  if (!raw) return {};
  if (raw === "none") {
    return {
      $or: [{ registeredStore: null }, { registeredStore: { $exists: false } }],
    };
  }

  const found = getStoreById(raw);
  if (!found) {
    throw new AppError(
      { field: "store", message: "找不到分店" },
      ErrorCode.BAD_REQUEST,
    );
  }

  return { registeredStore: found.storeId };
}

function spendFilter(minSpend) {
  const raw = String(minSpend ?? "").trim();
  if (!raw) return {};
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new AppError(
      { field: "minSpend", message: "累積消費須為 0 以上的數字" },
      ErrorCode.BAD_REQUEST,
    );
  }
  return { totalSpend: { $gte: amount } };
}

export function buildMemberFilter(q, line, vip, store, minSpend) {
  const parts = [
    memberSearchFilter(q),
    lineStatusFilter(line),
    vipStatusFilter(vip),
    storeFilter(store),
    spendFilter(minSpend),
  ].filter((part) => Object.keys(part).length);
  if (!parts.length) return {};
  if (parts.length === 1) return parts[0];
  return { $and: parts };
}

function memberSort(sort) {
  if (String(sort || "").trim() === "spend") {
    return { totalSpend: -1, createdAt: -1 };
  }
  return { lastUsedAt: -1, createdAt: -1 };
}

const MEMBER_PAGE_SIZE = 20;

function memberPageNumber(page) {
  const n = Number.parseInt(page, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return n;
}

export async function listMembers(q, line, vip, page, store, minSpend, sort, hasPet) {
  const filter = buildMemberFilter(q, line, vip, store, minSpend);
  const petMode = String(hasPet || "").trim().toLowerCase();
  if (petMode === "yes" || petMode === "no") {
    const petUserIds = await Pet.distinct("user");
    const petFilter = petMode === "yes" ? { _id: { $in: petUserIds } } : { _id: { $nin: petUserIds } };
    if (filter.$and) filter.$and.push(petFilter);
    else if (Object.keys(filter).length) Object.assign(filter, { $and: [{ ...filter }, petFilter] });
    else Object.assign(filter, petFilter);
  }
  const total = await User.countDocuments(filter);
  const pageCount = Math.max(1, Math.ceil(total / MEMBER_PAGE_SIZE));
  const current = Math.min(memberPageNumber(page), pageCount);

  const users = await populateUser(
    User.find(filter)
      .sort(memberSort(sort))
      .skip((current - 1) * MEMBER_PAGE_SIZE)
      .limit(MEMBER_PAGE_SIZE),
  );

  return {
    users: users.map((user) => user.toSafeJSON()),
    total,
    page: current,
    pageSize: MEMBER_PAGE_SIZE,
    pageCount,
  };
}

export async function getMember(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  const user = await populateUser(User.findById(id));
  if (!user) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  const transactions = await Transaction.find({
    user: user._id,
    source: { $nin: NON_SPEND_TRANSACTION_SOURCES },
  }).sort({
    orderedAt: -1,
    createdAt: -1,
  });
  return {
    user: user.toSafeJSON(),
    transactions: transactions.map((doc) => doc.toSafeJSON()),
    coupons: await listUserCoupons(user._id),
    pets: await listUserPets(user._id),
  };
}

export async function setMemberTags(id, tagIds = []) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  const user = await User.findById(id);
  if (!user) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  await applyTagIds(user, tagIds);

  return {
    user: user.toSafeJSON(),
  };
}

async function requireBranch(branchId) {
  const id = String(branchId || "").trim();
  if (id) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(
        { field: "branchId", message: "找不到分店" },
        ErrorCode.NOT_FOUND,
      );
    }
    const branch = requireStore(id);
    if (!branch) {
      throw new AppError(
        { field: "branchId", message: "找不到分店" },
        ErrorCode.NOT_FOUND,
      );
    }
    return branch;
  }

  // Default: 台北店
  const fallback = defaultStore();
  if (!fallback) {
    throw new AppError(
      { field: "branchId", message: "找不到分店" },
      ErrorCode.NOT_FOUND,
    );
  }
  return fallback;
}

async function recordBalanceAdjustment(user, before, { branchId, staff }) {
  const creditDelta = (user.storedCredit || 0) - before.storedCredit;
  if (creditDelta === 0) return null;

  const branch = await requireBranch(branchId);
  const now = new Date();
  const txnNo = generateTxnNo(now);
  const externalOrderId = `adjust-${txnNo}`;
  const signed =
    creditDelta > 0 ? `+${creditDelta}` : String(creditDelta);

  return Transaction.create({
    user: user._id,
    branch: branch._id,
    txnNo,
    orderNo: "",
    customerName: user.displayName || "",
    customerMobile: user.mobile || "",
    source: "後台調整",
    orderStatus: DEFAULT_TRANSACTION_ORDER_STATUS,
    staff: staff || "",
    note: `點數 ${signed}（${before.storedCredit} → ${user.storedCredit}）`,
    externalOrderId,
    items: [
      {
        name: creditDelta > 0 ? "點數增加" : "點數扣除",
        quantity: 1,
        unitPrice: creditDelta,
        subtotal: creditDelta,
      },
    ],
    totalAmount: creditDelta,
    importedAt: now,
    orderedAt: now,
  });
}

function toNonNegativeNumber(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(
      { field, message: `${field} must be a number >= 0` },
      ErrorCode.BAD_REQUEST,
    );
  }
  return n;
}

const VIP_EXPIRY_TIME_ZONE = "Asia/Taipei";

function oneYearVipExpiry(now = new Date()) {
  const parts = zonedParts(now, VIP_EXPIRY_TIME_ZONE);
  const probe = new Date(Date.UTC(parts.year + 1, parts.month - 1, parts.day));
  return zonedInstant(
    VIP_EXPIRY_TIME_ZONE,
    probe.getUTCFullYear(),
    probe.getUTCMonth() + 1,
    probe.getUTCDate(),
    23,
    59,
    59,
  );
}

function toFiniteNumber(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new AppError(
      { field, message: `${field} must be a number` },
      ErrorCode.BAD_REQUEST,
    );
  }
  return n;
}

export async function updateMember(id, payload = {}, manager) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  const user = await User.findById(id);
  if (!user) {
    throw new AppError("User not found", ErrorCode.NOT_FOUND);
  }

  if (payload.displayName !== undefined) {
    user.displayName = String(payload.displayName || "").trim();
  }

  if (payload.birthday !== undefined) {
    user.birthday = String(payload.birthday || "").trim();
  }

  if (payload.gender !== undefined) {
    const gender = String(payload.gender || "").trim();
    if (gender && !GENDERS.includes(gender)) {
      throw new AppError(
        { field: "gender", message: "gender is invalid" },
        ErrorCode.BAD_REQUEST,
      );
    }
    user.gender = gender;
  }

  if (payload.mobile !== undefined) {
    const mobile =
      normalizeMobile(payload.mobile) || String(payload.mobile || "").trim();
    if (mobile) {
      const taken = await User.findOne({ _id: { $ne: user._id }, mobile });
      if (taken) {
        throw new AppError(
          { field: "mobile", message: "mobile already in use" },
          ErrorCode.CONFLICT,
        );
      }
    }
    user.mobile = mobile;
  }

  const beforeBalance = {
    prepaidFeed: user.prepaidFeed || 0,
    storedCredit: user.storedCredit || 0,
  };

  if (payload.prepaidFeed !== undefined) {
    user.prepaidFeed = toNonNegativeNumber(payload.prepaidFeed, "prepaidFeed");
  }

  if (payload.storedCreditDelta !== undefined) {
    const delta = toFiniteNumber(payload.storedCreditDelta, "storedCreditDelta");
    if (delta === 0) {
      throw new AppError(
        { field: "storedCreditDelta", message: "調整金額不可為 0" },
        ErrorCode.BAD_REQUEST,
      );
    }
    const next = (user.storedCredit || 0) + delta;
    if (next < 0) {
      throw new AppError(
        { field: "storedCreditDelta", message: "點數不足，無法扣除" },
        ErrorCode.BAD_REQUEST,
      );
    }
    user.storedCredit = next;
  } else if (payload.storedCredit !== undefined) {
    user.storedCredit = toNonNegativeNumber(payload.storedCredit, "storedCredit");
  }

  const previousVip = getVipById(user.vip);

  if (payload.vipId !== undefined) {
    const vip = requireVip(payload.vipId);
    if (!vip) {
      throw new AppError(
        { field: "vipId", message: "找不到會員等級" },
        ErrorCode.NOT_FOUND,
      );
    }
    user.vip = vip._id;
  }

  const nextVip = getVipById(user.vip);
  const upgraded = (nextVip?.rank || 1) > (previousVip?.rank || 1);

  if (isBaseVip(nextVip)) {
    user.vipExpiresForever = false;
    user.vipExpiresManual = false;
    user.vipExpiresAt = null;
  } else if (upgraded || user.vipExpiresForever || !user.vipExpiresAt) {
    user.vipExpiresForever = false;
    user.vipExpiresManual = false;
    user.vipExpiresAt = oneYearVipExpiry();
  }

  if (payload.tagIds !== undefined) {
    await applyTagIds(user, payload.tagIds);
  }
  if (payload.tagIds === undefined) {
    await user.save();
  }

  const creditDelta = (user.storedCredit || 0) - beforeBalance.storedCredit;
  if (creditDelta !== 0) {
    try {
      await recordBalanceAdjustment(user, beforeBalance, {
        branchId: payload.branchId,
        staff: manager?.name || manager?.username || "",
      });
    } catch (error) {
      user.prepaidFeed = beforeBalance.prepaidFeed;
      user.storedCredit = beforeBalance.storedCredit;
      await user.save();
      throw error;
    }
    if (creditDelta > 0) {
      user.totalSpend = await getLifetimeSpend(user._id);
      await user.save();
    }
  }

  await user.populate("tags");

  return {
    user: user.toSafeJSON(),
  };
}
