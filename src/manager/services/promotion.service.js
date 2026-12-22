import mongoose from 'mongoose';
import Coupon from '../../models/Coupon.js';
import Pet from '../../models/Pet.js';
import Promotion, { PROMOTION_TYPES } from '../../models/Promotion.js';
import PromotionClaim from '../../models/PromotionClaim.js';
import Transaction from '../../models/Transaction.js';
import UserCoupon from '../../models/UserCoupon.js';
import User from '../../models/User.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { PosItem, orderHasPosItem } from '../../constants/posItems.js';
import { snapshotCoupon, resolveCouponExpiresAt } from '../../services/coupons.js';
import { saleAt } from '../../services/transactions.js';
import {
  getVipById,
  getVipBySlug,
  requireVip,
  vipGiftPromotion,
} from '../../data/vips.js';
import {
  FIRST_PET_GIFT,
  PET_BIRTHDAY_GIFT,
  petGiftPromotion,
} from '../../data/petGifts.js';

/** Taiwan local date parts for birthday matching. */
function taiwanNowParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [year, month, day] = fmt.format(date).split('-');
  return { year, month, day };
}

/** Accept YYYY-MM-DD or MM-DD. */
export function parseBirthdayMonth(birthday) {
  const raw = String(birthday || '').trim();
  if (!raw) return null;
  const match = raw.match(/(?:^|\D)(\d{4}-)?(\d{1,2})-(\d{1,2})(?:\D|$)/);
  if (!match) return null;
  const month = String(match[2]).padStart(2, '0');
  const day = String(match[3]).padStart(2, '0');
  if (Number(month) < 1 || Number(month) > 12) return null;
  if (Number(day) < 1 || Number(day) > 31) return null;
  return { month, day };
}

export async function listPromotions({ enabledOnly = false } = {}) {
  const filter = enabledOnly ? { enabled: true } : {};
  const promotions = await Promotion.find(filter)
    .populate('coupon')
    .sort({ createdAt: 1 });

  const order = {
    join: 0,
    'upgrade-gold': 1,
    'upgrade-black': 2,
    'birthday-gold': 3,
    'birthday-black': 4,
    [FIRST_PET_GIFT.key]: 5,
    [PET_BIRTHDAY_GIFT.key]: 6,
    'boarding-black': 7,
    'tortoise-essence-gold': 8,
    'tortoise-essence-black': 9,
    'tortoise-mask-black': 10,
  };
  promotions.sort(
    (a, b) => (order[a.key] ?? 99) - (order[b.key] ?? 99)
  );

  return {
    promotions: promotions.map((doc) => doc.toSafeJSON()),
  };
}

export async function updatePromotion(id, payload = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Promotion not found', ErrorCode.NOT_FOUND);
  }

  const promotion = await Promotion.findById(id);
  if (!promotion) {
    throw new AppError('Promotion not found', ErrorCode.NOT_FOUND);
  }

  if (payload.name !== undefined) {
    const name = String(payload.name || '').trim();
    if (!name) {
      throw new AppError(
        { field: 'name', message: 'name is required' },
        ErrorCode.BAD_REQUEST
      );
    }
    promotion.name = name;
  }

  if (payload.description !== undefined) {
    promotion.description = String(payload.description || '').trim();
  }

  if (payload.enabled !== undefined) {
    promotion.enabled = Boolean(payload.enabled);
  }

  if (payload.couponId !== undefined) {
    const couponId = String(payload.couponId || '').trim();
    if (!couponId) {
      promotion.coupon = null;
    } else {
      if (!mongoose.isValidObjectId(couponId)) {
        throw new AppError(
          { field: 'couponId', message: 'couponId is invalid' },
          ErrorCode.BAD_REQUEST
        );
      }
      const coupon = await Coupon.findById(couponId);
      if (!coupon) {
        throw new AppError(
          { field: 'couponId', message: 'coupon not found' },
          ErrorCode.BAD_REQUEST
        );
      }
      promotion.coupon = coupon._id;
    }
  }

  await promotion.save();
  await promotion.populate('coupon');

  return {
    promotion: promotion.toSafeJSON(),
  };
}

async function findEnabledByType(type) {
  if (!PROMOTION_TYPES.includes(type)) return null;
  return Promotion.findOne({ type, enabled: true }).populate('coupon');
}

/** Gift amount and copy come from src/data/vips.js / petGifts.js, not the stored coupon. */
function couponForGift(promotion, coupon) {
  const gift =
    vipGiftPromotion(promotion?.key) || petGiftPromotion(promotion?.key);
  if (!gift) return coupon;
  return {
    _id: coupon._id,
    name: gift.couponName,
    description: gift.couponDescription,
    type: coupon.type || 'amount',
    value: gift.amount,
    minSpend: coupon.minSpend || 0,
    expiryMode: 'relative',
    expireDays: gift.expireDays,
    startsAt: null,
    endsAt: null,
  };
}

async function tryClaimAndIssue(user, promotion, claimKey) {
  if (!user?._id || !promotion?._id || !claimKey) return null;
  if (!promotion.coupon) return null;

  const coupon =
    promotion.coupon && typeof promotion.coupon.toSafeJSON === 'function'
      ? promotion.coupon
      : await Coupon.findById(promotion.coupon);

  if (!coupon || coupon.enabled === false) return null;
  const giftCoupon = couponForGift(promotion, coupon);

  try {
    await PromotionClaim.create({
      user: user._id,
      promotion: promotion._id,
      claimKey,
    });
  } catch (error) {
    if (error?.code === 11000) return null;
    throw error;
  }

  const issuedAt = new Date();
  const expiresAt = resolveCouponExpiresAt(giftCoupon, issuedAt);
  const issued = await UserCoupon.create({
    user: user._id,
    ...snapshotCoupon(giftCoupon),
    status: 'available',
    source: 'promotion',
    promotion: promotion._id,
    promotionName: promotion.name || '',
    issuedAt,
    expiresAt,
  });

  await PromotionClaim.updateOne(
    { user: user._id, claimKey },
    { $set: { userCoupon: issued._id } }
  );

  return issued;
}

/** New LINE member — once. */
export async function issueJoinGift(user) {
  const promotion = await findEnabledByType('join');
  if (!promotion) return null;
  return tryClaimAndIssue(user, promotion, `join:${promotion.key}`);
}

function isBlackVipUser(user) {
  const vip = getVipById(user?.vip);
  return String(vip?.slug || '').toLowerCase() === 'black';
}

/** True when the pet profile has existed for at least one calendar year. */
function isPetProfileOneYearOld(createdAt, now = new Date()) {
  if (!createdAt) return false;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return false;
  const due = new Date(created);
  due.setFullYear(due.getFullYear() + 1);
  return now.getTime() >= due.getTime();
}

/**
 * @deprecated Immediate first-pet gift is disabled; kept for claim history only.
 */
export async function issueFirstPetGift() {
  return null;
}

/**
 * Annual first-pet birthday gift — black card only, once per calendar year.
 * Issued on the 1st of the first pet's birthday month (Asia/Taipei),
 * only after the first pet has been registered for at least one year.
 */
export async function issuePetBirthdayGift(user, { forceDayOne = true } = {}) {
  if (!user?._id) return null;
  if (!isBlackVipUser(user)) return null;

  const now = taiwanNowParts();
  if (forceDayOne && now.day !== '01') return null;

  const firstPet = await Pet.findOne({ user: user._id }).sort({
    createdAt: 1,
    _id: 1,
  });
  if (!firstPet) return null;
  if (!isPetProfileOneYearOld(firstPet.createdAt)) return null;

  const parts = parseBirthdayMonth(firstPet.birthday);
  if (!parts || parts.month !== now.month) return null;

  const promotion = await Promotion.findOne({
    key: PET_BIRTHDAY_GIFT.key,
    type: 'pet',
    enabled: true,
  }).populate('coupon');
  if (!promotion) return null;
  return tryClaimAndIssue(
    user,
    promotion,
    `pet-birthday:${now.year}`
  );
}

export function orderHasPosJoinGift(order) {
  return orderHasPosItem(order, PosItem.JOIN_GIFT);
}

async function findJoinPromotion() {
  return Promotion.findOne({ key: 'join', type: 'join' }).populate('coupon');
}

/**
 * Transaction contains 新客入會禮: record the welcome coupon as already used.
 * Once per member. An existing unused welcome coupon is redeemed instead of issuing another.
 */
export async function redeemPosJoinGift(user, { usedAt = new Date() } = {}) {
  if (!user?._id) return null;

  const promotion = await findJoinPromotion();
  if (!promotion?._id || !promotion.coupon) return null;

  const coupon =
    typeof promotion.coupon.toSafeJSON === 'function'
      ? promotion.coupon
      : await Coupon.findById(promotion.coupon);
  if (!coupon || coupon.enabled === false) return null;
  const giftCoupon = couponForGift(promotion, coupon);

  const claimKey = `join:${promotion.key}`;
  let claim = await PromotionClaim.findOne({ user: user._id, claimKey });
  if (!claim) {
    try {
      claim = await PromotionClaim.create({
        user: user._id,
        promotion: promotion._id,
        claimKey,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      claim = await PromotionClaim.findOne({ user: user._id, claimKey });
    }
  }
  if (!claim) return null;

  if (claim.userCoupon) {
    const issued = await UserCoupon.findById(claim.userCoupon);
    if (!issued) return { action: 'already', coupon: null };
    if (issued.status !== 'used') {
      issued.status = 'used';
      issued.usedAt = usedAt;
      await issued.save();
      return { action: 'redeemed', coupon: issued };
    }
    return { action: 'already', coupon: issued };
  }

  let issued = await UserCoupon.findOne({
    user: user._id,
    coupon: coupon._id,
  }).sort({ issuedAt: 1, createdAt: 1 });

  let action = 'already';
  if (!issued) {
    issued = await UserCoupon.create({
      user: user._id,
      ...snapshotCoupon(giftCoupon),
      status: 'used',
      source: 'promotion',
      promotion: promotion._id,
      promotionName: promotion.name || '',
      issuedAt: usedAt,
      usedAt,
      expiresAt: resolveCouponExpiresAt(giftCoupon, usedAt),
    });
    action = 'issued';
  } else if (issued.status !== 'used') {
    issued.status = 'used';
    issued.usedAt = usedAt;
    await issued.save();
    action = 'redeemed';
  }

  await PromotionClaim.updateOne(
    { _id: claim._id },
    { $set: { userCoupon: issued._id } }
  );

  return { action, coupon: issued };
}

export function orderHasPosLegacyRebate(order) {
  return orderHasPosItem(order, PosItem.LEGACY_TO_BLACK);
}

export function orderHasPosGoldUpgradeGift(order) {
  return orderHasPosItem(order, PosItem.GOLD_UPGRADE_GIFT);
}

export function orderHasPosBlackUpgradeGift(order) {
  return orderHasPosItem(order, PosItem.BLACK_UPGRADE_GIFT);
}

/**
 * Transaction contains 會員金卡升等禮 / 會員黑卡升等禮:
 * mark the matching upgrade coupon as used (or issue one already used).
 * Once per member per tier.
 */
export async function redeemPosUpgradeGift(
  user,
  slug,
  { usedAt = new Date() } = {}
) {
  if (!user?._id) return null;
  const tier = String(slug || '')
    .trim()
    .toLowerCase();
  if (tier !== 'gold' && tier !== 'black') return null;

  const vip = getVipBySlug(tier);
  const vipId = String(vip?.id || '');
  if (!vipId) return null;

  const promotion = await Promotion.findOne({
    key: `upgrade-${tier}`,
    type: 'upgrade',
  }).populate('coupon');
  if (!promotion?._id || !promotion.coupon) return null;

  const coupon =
    typeof promotion.coupon.toSafeJSON === 'function'
      ? promotion.coupon
      : await Coupon.findById(promotion.coupon);
  if (!coupon || coupon.enabled === false) return null;
  const giftCoupon = couponForGift(promotion, coupon);

  const claimKey = `upgrade:${vipId}`;
  let claim = await PromotionClaim.findOne({ user: user._id, claimKey });
  if (!claim) {
    try {
      claim = await PromotionClaim.create({
        user: user._id,
        promotion: promotion._id,
        claimKey,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      claim = await PromotionClaim.findOne({ user: user._id, claimKey });
    }
  }
  if (!claim) return null;

  if (claim.userCoupon) {
    const issued = await UserCoupon.findById(claim.userCoupon);
    if (!issued) return { action: 'already', coupon: null, slug: tier };
    if (issued.status !== 'used') {
      issued.status = 'used';
      issued.usedAt = usedAt;
      await issued.save();
      return { action: 'redeemed', coupon: issued, slug: tier };
    }
    return { action: 'already', coupon: issued, slug: tier };
  }

  let issued = await UserCoupon.findOne({
    user: user._id,
    coupon: coupon._id,
  }).sort({ issuedAt: 1, createdAt: 1 });

  let action = 'already';
  if (!issued) {
    issued = await UserCoupon.create({
      user: user._id,
      ...snapshotCoupon(giftCoupon),
      status: 'used',
      source: 'promotion',
      promotion: promotion._id,
      promotionName: promotion.name || '',
      issuedAt: usedAt,
      usedAt,
      expiresAt: resolveCouponExpiresAt(giftCoupon, usedAt),
    });
    action = 'issued';
  } else if (issued.status !== 'used') {
    issued.status = 'used';
    issued.usedAt = usedAt;
    await issued.save();
    action = 'redeemed';
  }

  await PromotionClaim.updateOne(
    { _id: claim._id },
    { $set: { userCoupon: issued._id } }
  );

  return { action, coupon: issued, slug: tier };
}

export async function redeemPosGoldUpgradeGift(user, opts) {
  return redeemPosUpgradeGift(user, 'gold', opts);
}

export async function redeemPosBlackUpgradeGift(user, opts) {
  return redeemPosUpgradeGift(user, 'black', opts);
}

export function orderHasPosGoldBirthdayGift(order) {
  return orderHasPosItem(order, PosItem.GOLD_BIRTHDAY_GIFT);
}

export function orderHasPosBlackBirthdayGift(order) {
  return orderHasPosItem(order, PosItem.BLACK_BIRTHDAY_GIFT);
}

/**
 * Transaction contains 會員金卡生日禮 / 會員黑卡生日禮:
 * mark the matching birthday coupon as used (or issue one already used).
 * Once per member per tier per calendar year (Asia/Taipei).
 */
export async function redeemPosBirthdayGift(
  user,
  slug,
  { usedAt = new Date() } = {}
) {
  if (!user?._id) return null;
  const tier = String(slug || '')
    .trim()
    .toLowerCase();
  if (tier !== 'gold' && tier !== 'black') return null;

  const year = taiwanNowParts(usedAt).year;
  if (!year) return null;

  const promotion = await Promotion.findOne({
    key: `birthday-${tier}`,
    type: 'birthday',
  }).populate('coupon');
  if (!promotion?._id || !promotion.coupon) return null;

  const coupon =
    typeof promotion.coupon.toSafeJSON === 'function'
      ? promotion.coupon
      : await Coupon.findById(promotion.coupon);
  if (!coupon || coupon.enabled === false) return null;
  const giftCoupon = couponForGift(promotion, coupon);

  const claimKey = `birthday:${tier}:${year}`;
  let claim = await PromotionClaim.findOne({ user: user._id, claimKey });
  if (!claim) {
    try {
      claim = await PromotionClaim.create({
        user: user._id,
        promotion: promotion._id,
        claimKey,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      claim = await PromotionClaim.findOne({ user: user._id, claimKey });
    }
  }
  if (!claim) return null;

  if (claim.userCoupon) {
    const issued = await UserCoupon.findById(claim.userCoupon);
    if (!issued) return { action: 'already', coupon: null, slug: tier };
    if (issued.status !== 'used') {
      issued.status = 'used';
      issued.usedAt = usedAt;
      await issued.save();
      return { action: 'redeemed', coupon: issued, slug: tier };
    }
    return { action: 'already', coupon: issued, slug: tier };
  }

  const namePattern =
    tier === 'gold' ? /金卡生日禮/ : /黑卡生日禮/;
  let issued = await UserCoupon.findOne({
    user: user._id,
    status: { $ne: 'used' },
    $or: [
      { coupon: coupon._id },
      { name: namePattern },
      { promotionName: namePattern },
    ],
  }).sort({ issuedAt: 1, createdAt: 1 });

  if (!issued) {
    issued = await UserCoupon.findOne({
      user: user._id,
      $or: [
        { coupon: coupon._id },
        { name: namePattern },
        { promotionName: namePattern },
      ],
    }).sort({ issuedAt: 1, createdAt: 1 });
  }

  let action = 'already';
  if (!issued) {
    issued = await UserCoupon.create({
      user: user._id,
      ...snapshotCoupon(giftCoupon),
      status: 'used',
      source: 'promotion',
      promotion: promotion._id,
      promotionName: promotion.name || '',
      issuedAt: usedAt,
      usedAt,
      expiresAt: resolveCouponExpiresAt(giftCoupon, usedAt),
    });
    action = 'issued';
  } else if (issued.status !== 'used') {
    issued.status = 'used';
    issued.usedAt = usedAt;
    if (!issued.promotion) issued.promotion = promotion._id;
    if (!issued.promotionName) issued.promotionName = promotion.name || '';
    if (!issued.coupon) issued.coupon = coupon._id;
    await issued.save();
    action = 'redeemed';
  }

  await PromotionClaim.updateOne(
    { _id: claim._id },
    { $set: { userCoupon: issued._id } }
  );

  return { action, coupon: issued, slug: tier };
}

export async function redeemPosGoldBirthdayGift(user, opts) {
  return redeemPosBirthdayGift(user, 'gold', opts);
}

export async function redeemPosBlackBirthdayGift(user, opts) {
  return redeemPosBirthdayGift(user, 'black', opts);
}

const LEGACY_REBATE_MEMBERSHIP_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Raise a legacy-rebate member to black.
 * Already-black members stay as they are.
 */
export async function promoteLegacyMemberToBlack(user, { from = new Date() } = {}) {
  const black = requireVip(getVipBySlug('black')?.id);
  if (!black) return 'skipped';

  const current = getVipById(user.vip);
  if ((current?.rank || 0) >= (black.rank || 3)) return 'already';

  const start = new Date(from);
  const vipExpiresAt = new Date(
    (Number.isNaN(start.getTime()) ? Date.now() : start.getTime()) +
      LEGACY_REBATE_MEMBERSHIP_MS
  );
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        vip: black._id,
        vipExpiresAt,
        vipExpiresForever: false,
        vipExpiresManual: false,
      },
    }
  );
  user.vip = black._id;
  user.vipExpiresAt = vipExpiresAt;
  user.vipExpiresForever = false;
  user.vipExpiresManual = false;
  return 'upgraded';
}

/** @deprecated Use promoteLegacyMemberToBlack — legacy rebate now maps to black. */
export async function promoteLegacyMemberToGold(user, opts) {
  return promoteLegacyMemberToBlack(user, opts);
}

/**
 * Transaction contains 舊會員轉黑卡: become black.
 * No coupon is issued for this path anymore.
 */
export async function redeemPosLegacyRebate(user, { usedAt = new Date() } = {}) {
  if (!user?._id) return null;
  const vip = await promoteLegacyMemberToBlack(user, { from: usedAt });
  return { action: vip === 'already' ? 'already' : vip, vip };
}

/** Apply in-store coupon lines on one imported order. */
export async function redeemPosOrderGifts(user, order, usedAt = new Date()) {
  if (!user?._id || !order) return;
  if (orderHasPosJoinGift(order)) {
    await redeemPosJoinGift(user, { usedAt });
  }
  if (orderHasPosGoldUpgradeGift(order)) {
    await redeemPosGoldUpgradeGift(user, { usedAt });
  }
  if (orderHasPosBlackUpgradeGift(order)) {
    await redeemPosBlackUpgradeGift(user, { usedAt });
  }
  if (orderHasPosGoldBirthdayGift(order)) {
    await redeemPosGoldBirthdayGift(user, { usedAt });
  }
  if (orderHasPosBlackBirthdayGift(order)) {
    await redeemPosBlackBirthdayGift(user, { usedAt });
  }
  if (orderHasPosLegacyRebate(order)) {
    await redeemPosLegacyRebate(user, { usedAt });
  }
}

async function backfillPosItem(itemName, redeem) {
  const txns = await Transaction.find({ 'items.name': itemName })
    .select('user orderedAt createdAt')
    .sort({ orderedAt: 1, createdAt: 1, _id: 1 });

  const firstByUser = new Map();
  for (const txn of txns) {
    const id = String(txn.user || '');
    if (!id || firstByUser.has(id)) continue;
    firstByUser.set(id, saleAt(txn));
  }

  const results = [];
  for (const [id, usedAt] of firstByUser) {
    const user = await User.findById(id);
    if (!user) {
      results.push({ userId: id, action: 'missing-user' });
      continue;
    }
    const outcome = await redeem(user, { usedAt });
    results.push({
      userId: id,
      mobile: user.mobile || '',
      displayName: user.displayName || '',
      action: outcome?.action || 'skipped',
      vip: outcome?.vip || '',
    });
  }
  return results;
}

/** One welcome-coupon redemption per member who already has the POS line. */
export async function backfillPosJoinGifts() {
  return backfillPosItem(PosItem.JOIN_GIFT, redeemPosJoinGift);
}

/** One gold-upgrade-coupon redemption per member who already has the POS line. */
export async function backfillPosGoldUpgradeGifts() {
  return backfillPosItem(PosItem.GOLD_UPGRADE_GIFT, redeemPosGoldUpgradeGift);
}

/** One black-upgrade-coupon redemption per member who already has the POS line. */
export async function backfillPosBlackUpgradeGifts() {
  return backfillPosItem(PosItem.BLACK_UPGRADE_GIFT, redeemPosBlackUpgradeGift);
}

/** One gold-birthday-coupon redemption per member who already has the POS line. */
export async function backfillPosGoldBirthdayGifts() {
  return backfillPosItem(PosItem.GOLD_BIRTHDAY_GIFT, redeemPosGoldBirthdayGift);
}

/** One black-birthday-coupon redemption per member who already has the POS line. */
export async function backfillPosBlackBirthdayGifts() {
  return backfillPosItem(PosItem.BLACK_BIRTHDAY_GIFT, redeemPosBlackBirthdayGift);
}

/** One legacy-rebate redemption per member who already has the POS line. */
export async function backfillPosLegacyRebates() {
  return backfillPosItem(PosItem.LEGACY_TO_BLACK, redeemPosLegacyRebate);
}

/**
 * Anyone with POS 舊會員轉黑卡 becomes black.
 * Does not issue black upgrade gifts.
 */
export async function promoteLegacyRebateHolders() {
  const userIds = await Transaction.distinct('user', {
    'items.name': PosItem.LEGACY_TO_BLACK,
  });

  const results = [];
  for (const id of userIds) {
    if (!id) continue;
    const user = await User.findById(id);
    if (!user) {
      results.push({ userId: String(id), vip: 'missing-user' });
      continue;
    }
    const prev = getVipById(user.vip);
    const vip = await promoteLegacyMemberToBlack(user);
    results.push({
      userId: String(user._id),
      mobile: user.mobile || '',
      displayName: user.displayName || '',
      prevVip: prev?.slug || '',
      vip,
    });
  }
  return results;
}

/**
 * VIP rank increased — once per target tier (gold / black different coupons).
 * Prefer calling via onVipUpgraded() in services/vip.js (upgrade side-effects hub).
 * @param {object} user
 * @param {object} toVip — vip JSON / requireVip result after upgrade
 */
export async function issueUpgradeGift(user, toVip) {
  const vip = getVipById(toVip) || toVip;
  const vipId = String(vip?.id || vip?._id || '');
  const slug = String(vip?.slug || '').trim().toLowerCase();
  if (!vipId || (vip?.rank || 0) <= 1) return null;
  if (slug !== 'gold' && slug !== 'black') return null;

  const promotion = await Promotion.findOne({
    key: `upgrade-${slug}`,
    type: 'upgrade',
    enabled: true,
  }).populate('coupon');
  if (!promotion) return null;
  return tryClaimAndIssue(user, promotion, `upgrade:${vipId}`);
}

/**
 * VIP birthday gift — amount from src/data/vips.js, once per calendar year.
 * Issued on the 1st of the birthday month (Asia/Taipei).
 */
export async function issueBirthdayGift(user, { forceDayOne = true } = {}) {
  const vip = getVipById(user?.vip);
  const slug = String(vip?.slug || '').trim().toLowerCase();
  if (slug !== 'gold' && slug !== 'black') return null;

  const parts = parseBirthdayMonth(user?.birthday);
  if (!parts) return null;

  const now = taiwanNowParts();
  if (parts.month !== now.month) return null;
  if (forceDayOne && now.day !== '01') return null;

  const promotion = await Promotion.findOne({
    key: `birthday-${slug}`,
    type: 'birthday',
    enabled: true,
  }).populate('coupon');
  if (!promotion) return null;
  return tryClaimAndIssue(user, promotion, `birthday:${slug}:${now.year}`);
}

/**
 * Monthly agenda check (Asia/Taipei, 1st of month).
 * Member + first-pet birthday gifts issue only on the 1st of the birthday month.
 */
export async function runDailyPromotionChecks() {
  const now = taiwanNowParts();
  const result = {
    date: `${now.year}-${now.month}-${now.day}`,
    birthday: { eligible: false, scanned: 0, issued: 0, skipped: 0 },
    petBirthday: { eligible: false, scanned: 0, issued: 0, skipped: 0 },
  };

  if (now.day !== '01') {
    return result;
  }

  result.birthday.eligible = true;
  result.petBirthday.eligible = true;
  const month = now.month;
  const goldVipId = getVipBySlug('gold')?.id;
  const blackVipId = getVipBySlug('black')?.id;
  const vipIds = [goldVipId, blackVipId].filter(Boolean);

  const users = await User.find({
    birthday: { $gt: '' },
    ...(vipIds.length ? { vip: { $in: vipIds } } : {}),
    $or: [
      { birthday: { $regex: `-${month}-` } },
      { birthday: { $regex: `^${month}-` } },
    ],
  }).select('_id birthday vip');

  result.birthday.scanned = users.length;

  for (const user of users) {
    try {
      const issued = await issueBirthdayGift(user, { forceDayOne: true });
      if (issued) result.birthday.issued += 1;
      else result.birthday.skipped += 1;
    } catch (error) {
      result.birthday.skipped += 1;
      console.error(
        `Birthday gift failed for user ${user._id}:`,
        error?.message || error
      );
    }
  }

  const firstPets = await Pet.aggregate([
    { $sort: { createdAt: 1, _id: 1 } },
    {
      $group: {
        _id: '$user',
        birthday: { $first: '$birthday' },
      },
    },
    {
      $match: {
        birthday: { $regex: `-${month}-` },
      },
    },
  ]);

  result.petBirthday.scanned = firstPets.length;

  for (const row of firstPets) {
    const userId = row?._id;
    if (!userId) {
      result.petBirthday.skipped += 1;
      continue;
    }
    try {
      const user = await User.findById(userId).select('_id vip');
      if (!user || !isBlackVipUser(user)) {
        result.petBirthday.skipped += 1;
        continue;
      }
      const issued = await issuePetBirthdayGift(user, { forceDayOne: true });
      if (issued) result.petBirthday.issued += 1;
      else result.petBirthday.skipped += 1;
    } catch (error) {
      result.petBirthday.skipped += 1;
      console.error(
        `Pet birthday gift failed for user ${userId}:`,
        error?.message || error
      );
    }
  }

  return result;
}

const BLACK_BOARDING_PROMOTION_KEY = 'boarding-black';
const BLACK_BOARDING_GIFT_COUNT = 5;

function boardingPeriodKey(user, now = new Date()) {
  if (user?.vipExpiresAt) {
    const expiry = new Date(user.vipExpiresAt);
    if (!Number.isNaN(expiry.getTime())) {
      const { year, month, day } = taiwanNowParts(expiry);
      return `${year}-${month}-${day}`;
    }
  }
  return taiwanNowParts(now).year;
}

/**
 * Issue 5 annual pet boarding coupons for a black-tier membership year.
 * Triggered on black upgrade and on each annual renewal (keyed by vipExpiresAt).
 */
export async function issueBlackBoardingGift(user, { now = new Date() } = {}) {
  if (!user?._id) return [];

  const promotion = await Promotion.findOne({
    key: BLACK_BOARDING_PROMOTION_KEY,
    enabled: true,
  }).populate('coupon');
  if (!promotion?.coupon) return [];

  const periodKey = boardingPeriodKey(user, now);
  const issued = [];
  for (let i = 1; i <= BLACK_BOARDING_GIFT_COUNT; i += 1) {
    const claimKey = `${BLACK_BOARDING_PROMOTION_KEY}:${periodKey}:${i}`;
    const coupon = await tryClaimAndIssue(user, promotion, claimKey);
    if (coupon) issued.push(coupon);
  }
  return issued;
}

const GOLD_TORTOISE_ESSENCE_PROMOTION_KEY = 'tortoise-essence-gold';
const GOLD_TORTOISE_ESSENCE_GIFT_COUNT = 4;

/**
 * Issue 4 annual tortoise essence care coupons for a gold-tier membership year.
 * Triggered on gold upgrade and on each annual renewal (keyed by vipExpiresAt).
 */
export async function issueGoldTortoiseEssenceGift(user, { now = new Date() } = {}) {
  if (!user?._id) return [];

  const promotion = await Promotion.findOne({
    key: GOLD_TORTOISE_ESSENCE_PROMOTION_KEY,
    enabled: true,
  }).populate('coupon');
  if (!promotion?.coupon) return [];

  const periodKey = boardingPeriodKey(user, now);
  const issued = [];
  for (let i = 1; i <= GOLD_TORTOISE_ESSENCE_GIFT_COUNT; i += 1) {
    const claimKey = `${GOLD_TORTOISE_ESSENCE_PROMOTION_KEY}:${periodKey}:${i}`;
    const coupon = await tryClaimAndIssue(user, promotion, claimKey);
    if (coupon) issued.push(coupon);
  }
  return issued;
}

const BLACK_TORTOISE_CARE_PROMOTIONS = [
  { key: 'tortoise-essence-black', count: 4 },
  { key: 'tortoise-mask-black', count: 2 },
];

/**
 * Issue annual tortoise care coupons for a black-tier membership year:
 * 4 essence care coupons and 2 mud mask care coupons.
 * Triggered on black upgrade and on each annual renewal (keyed by vipExpiresAt).
 */
export async function issueBlackTortoiseCareGift(user, { now = new Date() } = {}) {
  if (!user?._id) return [];

  const periodKey = boardingPeriodKey(user, now);
  const issued = [];
  for (const def of BLACK_TORTOISE_CARE_PROMOTIONS) {
    const promotion = await Promotion.findOne({
      key: def.key,
      enabled: true,
    }).populate('coupon');
    if (!promotion?.coupon) continue;

    for (let i = 1; i <= def.count; i += 1) {
      const claimKey = `${def.key}:${periodKey}:${i}`;
      const coupon = await tryClaimAndIssue(user, promotion, claimKey);
      if (coupon) issued.push(coupon);
    }
  }
  return issued;
}

export async function issuePendingPromotions(user, { isNew = false } = {}) {
  const results = [];
  if (isNew) {
    const join = await issueJoinGift(user);
    if (join) results.push(join);
  }
  // Member / pet birthday gifts are issued by Agenda on the 1st of the birthday month.
  return results;
}
