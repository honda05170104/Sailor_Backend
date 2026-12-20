import crypto from 'crypto';
import User, { GENDERS } from '../../models/User.js';
import Token from '../../models/Token.js';
import Transaction from '../../models/Transaction.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import {
  exchangeLineCodeForAccessToken,
  getVerifiedLineProfile,
} from './line.service.js';
import { normalizeMobile } from '../../services/orderImport.js';
import { parseStoreNumber } from '../../data/stores.js';
import {
  defaultVip,
  syncUserVip,
  vipProgress,
  listVips,
  NON_SPEND_TRANSACTION_SOURCES,
} from '../../services/vip.js';
import { applyTagIds } from '../../services/tags.js';
import { listUserCoupons, countAvailableCoupons } from '../../manager/services/coupon.service.js';
import { issuePendingPromotions } from '../../manager/services/promotion.service.js';
import { listUserPets } from './pet.service.js';

async function presentUser(user) {
  await user.populate([{ path: 'tags' }]);
  const progress = await vipProgress(user);
  return {
    ...user.toSafeJSON(),
    pets: await listUserPets(user._id),
    couponCount: await countAvailableCoupons(user._id),
    /** Near-year spend used for VIP thresholds. */
    yearSpend: progress.yearSpend,
    /** Next tier to unlock; null if already top tier. */
    nextVip: progress.nextVip,
    /** Amount still needed (yearSpend) to reach nextVip. */
    spendToNext: progress.spendToNext,
    /** Current membership end date. Null when vipExpiresForever is true. */
    vipExpiresAt: progress.vipExpiresAt,
    /** True when an admin set the membership to never expire. */
    vipExpiresForever: progress.vipExpiresForever,
    vipProgress: {
      yearSpend: progress.yearSpend,
      nextVip: progress.nextVip,
      spendToNext: progress.spendToNext,
      vipExpiresAt: progress.vipExpiresAt,
      vipExpiresForever: progress.vipExpiresForever,
      goldProtectExpiresAt: progress.goldProtectExpiresAt,
    },
  };
}

async function safeIssuePromotions(user, options) {
  try {
    await issuePendingPromotions(user, options);
  } catch (error) {
    console.error('Failed to issue promotions:', error?.message || error);
  }
}

async function requireAccessToken(accessToken) {
  if (!accessToken) {
    throw new AppError(
      { field: 'accessToken', message: 'accessToken is required' },
      ErrorCode.BAD_REQUEST
    );
  }
}

async function getLineProfileOrThrow(accessToken) {
  try {
    return await getVerifiedLineProfile(accessToken);
  } catch {
    throw new AppError('Invalid LINE access token', ErrorCode.UNAUTHORIZED);
  }
}

async function issueAuthToken(user) {
  await Token.deleteMany({ user: user._id });

  const tokenDoc = await Token.create({
    token: crypto.randomBytes(32).toString('hex'),
    issuedAt: new Date(),
    user: user._id,
  });

  return tokenDoc.token;
}

async function listTransactions(user) {
  const transactions = await Transaction.find({
    user: user._id,
    source: { $nin: NON_SPEND_TRANSACTION_SOURCES },
  }).sort({
    orderedAt: -1,
    createdAt: -1,
  });

  return transactions.map((doc) => doc.toSafeJSON());
}

async function claimImportedUserByMobile(user, mobile) {
  if (!mobile || mobile.length < 9) return;

  const existing = await User.findOne({
    _id: { $ne: user._id },
    mobile,
  });

  if (!existing) return;

  if (existing.lineUserId) {
    throw new AppError(
      { field: 'mobile', message: 'mobile already in use' },
      ErrorCode.CONFLICT
    );
  }

  await Transaction.updateMany(
    { user: existing._id },
    { $set: { user: user._id } }
  );

  if (!user.displayName && existing.displayName) {
    user.displayName = existing.displayName;
  }
  if (!user.birthday && existing.birthday) {
    user.birthday = existing.birthday;
  }
  user.totalSpend = (user.totalSpend || 0) + (existing.totalSpend || 0);
  user.prepaidFeed = (user.prepaidFeed || 0) + (existing.prepaidFeed || 0);
  user.storedCredit = (user.storedCredit || 0) + (existing.storedCredit || 0);

  await existing.deleteOne();
  await syncUserVip(user);
}

export async function exchangeLineToken({ code, redirectUri, codeVerifier } = {}) {
  if (!code) {
    throw new AppError(
      { field: 'code', message: 'code is required' },
      ErrorCode.BAD_REQUEST
    );
  }
  if (!redirectUri) {
    throw new AppError(
      { field: 'redirectUri', message: 'redirectUri is required' },
      ErrorCode.BAD_REQUEST
    );
  }
  if (!codeVerifier) {
    throw new AppError(
      { field: 'codeVerifier', message: 'codeVerifier is required' },
      ErrorCode.BAD_REQUEST
    );
  }

  try {
    const accessToken = await exchangeLineCodeForAccessToken({
      code,
      redirectUri,
      codeVerifier,
    });
    return { accessToken };
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status === 400) {
      throw new AppError(error.message || 'Missing LINE authorization parameters', ErrorCode.BAD_REQUEST);
    }
    if (status === 401) {
      throw new AppError(error.message || 'Unable to exchange LINE access token', ErrorCode.UNAUTHORIZED);
    }
    throw new AppError(error.message || 'LINE channel is not configured', ErrorCode.INTERNAL_SERVER_ERROR);
  }
}

export async function authWithLine({ accessToken, storeId }) {
  await requireAccessToken(accessToken);
  const profile = await getLineProfileOrThrow(accessToken);
  const registeredStore = parseStoreNumber(storeId);

  let user = await User.findOne({ lineUserId: profile.lineUserId });
  const isNew = !user;

  if (!user) {
    user = await User.create({
      lineUserId: profile.lineUserId,
      displayName: profile.displayName || '',
      avatarUrl: profile.avatarUrl || '',
      vip: (await defaultVip())._id,
      registeredStore,
    });
  } else {
    user.displayName = profile.displayName || user.displayName;
    if (!user.avatarUrl && profile.avatarUrl) {
      user.avatarUrl = profile.avatarUrl;
    }
    if (registeredStore != null && user.registeredStore !== registeredStore) {
      user.registeredStore = registeredStore;
    }
    await user.save();
  }

  await safeIssuePromotions(user, { isNew });

  const token = await issueAuthToken(user);

  return {
    token,
    user: await presentUser(user),
    isNew,
  };
}

export async function loginDev({ lineUserId, displayName, avatarUrl } = {}) {
  if (process.env.ALLOW_DEV_LOGIN !== 'true') {
    throw new AppError('Dev login is disabled', ErrorCode.FORBIDDEN);
  }

  let user = await User.findOne({ lineUserId: lineUserId || 'dev-user' });

  const isNew = !user;

  if (!user) {
    user = await User.create({
      lineUserId: lineUserId || 'dev-user',
      displayName: displayName || 'Dev User',
      avatarUrl: avatarUrl || '',
      vip: (await defaultVip())._id,
    });
  } else {
    user.displayName = displayName || user.displayName;
    await user.save();
  }

  await safeIssuePromotions(user, { isNew });

  const token = await issueAuthToken(user);

  return {
    token,
    user: await presentUser(user),
  };
}

export async function logout(user, token) {
  if (token) {
    await Token.deleteOne({ token, user: user._id });
  } else {
    await Token.deleteMany({ user: user._id });
  }
  return null;
}

export async function getMe(user, { storeId } = {}) {
  const registeredStore = parseStoreNumber(storeId);
  if (registeredStore != null && user.registeredStore !== registeredStore) {
    user.registeredStore = registeredStore;
    await user.save();
  }
  await safeIssuePromotions(user);
  return {
    user: await presentUser(user),
  };
}

export async function getVips() {
  return {
    vips: listVips(),
  };
}

export async function getCoupons(user) {
  const coupons = await listUserCoupons(user._id);
  return {
    couponCount: coupons.filter((coupon) => coupon.status === 'available').length,
    coupons,
  };
}

export async function updateTags(user, { tagIds } = {}) {
  await applyTagIds(user, tagIds);
  return {
    user: await presentUser(user),
  };
}

export async function getTransactions(user) {
  return {
    transactions: await listTransactions(user),
  };
}

export async function updateProfile(user, payload = {}) {
  const birthday = String(payload.birthday ?? '').trim();
  const mobile = normalizeMobile(payload.mobile);
  const gender = String(payload.gender ?? '').trim();
  const errors = [];

  if (!birthday) {
    errors.push({ field: 'birthday', message: 'birthday is required' });
  }
  if (!mobile || mobile.length < 9) {
    errors.push({ field: 'mobile', message: 'mobile is required' });
  }
  if (!GENDERS.includes(gender)) {
    errors.push({ field: 'gender', message: 'gender is required' });
  }
  if (errors.length) {
    throw new AppError(errors, ErrorCode.BAD_REQUEST);
  }

  user.birthday = birthday;
  user.mobile = mobile;
  user.gender = gender;
  await claimImportedUserByMobile(user, user.mobile);
  await syncUserVip(user);

  await user.save();
  await safeIssuePromotions(user);

  return {
    user: await presentUser(user),
  };
}

export async function syncLineAvatar(user, { accessToken }) {
  await requireAccessToken(accessToken);
  const profile = await getLineProfileOrThrow(accessToken);

  if (profile.lineUserId !== user.lineUserId) {
    throw new AppError('LINE account mismatch', ErrorCode.FORBIDDEN);
  }

  if (!profile.avatarUrl) {
    throw new AppError('LINE account has no avatar', ErrorCode.BAD_REQUEST);
  }

  user.avatarUrl = profile.avatarUrl;
  await user.save();

  return {
    user: await presentUser(user),
  };
}
