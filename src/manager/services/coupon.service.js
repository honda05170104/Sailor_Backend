import mongoose from 'mongoose';
import Coupon from '../../models/Coupon.js';
import Promotion from '../../models/Promotion.js';
import UserCoupon from '../../models/UserCoupon.js';
import User from '../../models/User.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import {
  COUPON_CATEGORIES,
  effectiveCouponStatus,
  parseCouponFields,
  parseOptionalDate,
  resolveCouponExpiresAt,
  assertCouponIssuable,
  snapshotCoupon,
} from '../../services/coupons.js';
import { multicastCoupon } from '../../services/lineMessaging.js';
async function expireStaleCoupons(userId) {
  await UserCoupon.updateMany(
    {
      user: userId,
      status: 'available',
      expiresAt: { $ne: null, $lt: new Date() },
    },
    { $set: { status: 'expired' } }
  );
}

export async function listCoupons({ category } = {}) {
  const filter = {};
  const raw = String(category || '')
    .trim()
    .toLowerCase();
  if (raw && COUPON_CATEGORIES.includes(raw)) {
    filter.category = raw;
  }

  const coupons = await Coupon.find(filter).sort({ createdAt: -1 });
  return {
    coupons: coupons.map((coupon) => coupon.toSafeJSON()),
  };
}

export async function createCoupon(payload = {}) {
  const fields = parseCouponFields(payload);
  const coupon = await Coupon.create(fields);
  return {
    coupon: coupon.toSafeJSON(),
  };
}

export async function updateCoupon(id, payload = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const fields = parseCouponFields(payload, coupon);
  Object.assign(coupon, fields);
  await coupon.save();

  return {
    coupon: coupon.toSafeJSON(),
  };
}

/** Issued coupons keep their own snapshot, so members can still use them after this. */
export async function removeCoupon(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const promotions = await Promotion.find({ coupon: coupon._id }).select('name');
  if (promotions.length) {
    const names = promotions.map((promotion) => `「${promotion.name}」`).join('、');
    throw new AppError(
      `這張券綁在優惠活動${names}，請先到優惠活動改用其他券再刪除`,
      ErrorCode.CONFLICT
    );
  }

  await coupon.deleteOne();
  return { id: coupon._id };
}

export async function listUserCoupons(userId) {
  await expireStaleCoupons(userId);
  const coupons = await UserCoupon.find({ user: userId }).sort({
    issuedAt: -1,
    createdAt: -1,
  });
  return coupons.map((coupon) => coupon.toSafeJSON());
}

export async function countAvailableCoupons(userId) {
  await expireStaleCoupons(userId);
  return UserCoupon.countDocuments({ user: userId, status: 'available' });
}

export async function issueCoupon(userId, { couponId, expiresAt, employeeCode, storeId } = {}) {
  if (!mongoose.isValidObjectId(userId)) {
    throw new AppError('User not found', ErrorCode.NOT_FOUND);
  }
  if (!mongoose.isValidObjectId(couponId)) {
    throw new AppError(
      { field: 'couponId', message: 'couponId is required' },
      ErrorCode.BAD_REQUEST
    );
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', ErrorCode.NOT_FOUND);
  }

  const coupon = await Coupon.findById(couponId);
  if (!coupon) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }
  if (coupon.enabled === false) {
    throw new AppError(
      { field: 'couponId', message: 'coupon is disabled' },
      ErrorCode.BAD_REQUEST
    );
  }

  assertCouponIssuable(coupon);

  const issuedAt = new Date();
  const expiry =
    expiresAt !== undefined && expiresAt !== ''
      ? parseOptionalDate(expiresAt, 'expiresAt')
      : resolveCouponExpiresAt(coupon, issuedAt);

  if (expiry && expiry < issuedAt) {
    throw new AppError(
      { field: 'expiresAt', message: 'expiresAt must be in the future' },
      ErrorCode.BAD_REQUEST
    );
  }

  const issued = await UserCoupon.create({
    user: user._id,
    ...snapshotCoupon(coupon),
    status: 'available',
    source: 'manual',
    issuedAt,
    expiresAt: expiry,
    issuedByCode: String(employeeCode || '').trim(),
    issuedStoreId: storeId ?? null,
  });

  // 如果會員有綁 LINE，發送優惠券通知
  if (user.lineUserId) {
    try {
      await multicastCoupon([user.lineUserId], coupon.toSafeJSON(), '您收到新的優惠券！');
    } catch (error) {
      console.warn('LINE coupon notification failed:', error.message);
      // 不影響優惠券發放，只記錄錯誤
    }
  }

  return {
    coupon: issued.toSafeJSON(),
  };
}

export async function useUserCoupon(id, { employeeCode, storeId } = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const issued = await UserCoupon.findById(id);
  if (!issued) {
    throw new AppError('Coupon not found', ErrorCode.NOT_FOUND);
  }

  const status = effectiveCouponStatus(issued);
  if (status === 'used') {
    throw new AppError('Coupon already used', ErrorCode.CONFLICT);
  }
  if (status === 'expired') {
    issued.status = 'expired';
    await issued.save();
    throw new AppError('Coupon expired', ErrorCode.BAD_REQUEST);
  }

  issued.status = 'used';
  issued.usedAt = new Date();
  issued.usedByCode = String(employeeCode || '').trim();
  issued.usedStoreId = storeId ?? null;
  await issued.save();

  return {
    coupon: issued.toSafeJSON(),
  };
}
