import { ObjectId } from 'mongodb';
import { resolveCouponExpiresAt } from '../services/coupons.js';

/**
 * Initialize black-card annual tortoise care promotions:
 * 4 essence care coupons and 2 mud mask care coupons per membership year.
 * Backfills the current membership year's coupons for existing black members.
 */
const BLACK_VIP_ID = '6a96b19f24ebb49b9046b618';

const GIFT_PLANS = [
  {
    promotionKey: 'tortoise-essence-black',
    promotionName: '黑卡年度精華護理禮',
    promotionDescription:
      '黑卡會員升等當下與每年續卡週年日自動發放 4 張陸龜保濕精華護理券，效期 365 天。',
    couponName: '陸龜保濕精華護理',
    couponDescription: '憑券可兌換陸龜保濕精華護理服務，無金額折抵。',
    count: 4,
  },
  {
    promotionKey: 'tortoise-mask-black',
    promotionName: '黑卡年度泥膜護理禮',
    promotionDescription:
      '黑卡會員升等當下與每年續卡週年日自動發放 2 張陸龜保濕泥膜護理券，效期 365 天。',
    couponName: '陸龜保濕泥膜護理',
    couponDescription: '憑券可兌換陸龜保濕泥膜護理服務，無金額折抵。',
    count: 2,
  },
];

function taiwanDateKey(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

function periodKeyForUser(user, now) {
  if (user?.vipExpiresAt) {
    const expiry = new Date(user.vipExpiresAt);
    if (!Number.isNaN(expiry.getTime())) {
      return taiwanDateKey(expiry);
    }
  }
  return taiwanDateKey(now).slice(0, 4);
}

async function ensureCoupon(db, plan, now) {
  let coupon = await db.collection('coupons').findOne({
    name: plan.couponName,
  });
  if (coupon) return coupon;

  const inserted = await db.collection('coupons').insertOne({
    name: plan.couponName,
    description: plan.couponDescription,
    type: 'function',
    value: 0,
    minSpend: 0,
    category: 'general',
    expiryMode: 'relative',
    startsAt: null,
    endsAt: null,
    expireDays: 365,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  });
  return db.collection('coupons').findOne({ _id: inserted.insertedId });
}

async function ensurePromotion(db, plan, coupon, now) {
  let promotion = await db.collection('promotions').findOne({
    key: plan.promotionKey,
  });

  if (!promotion) {
    const inserted = await db.collection('promotions').insertOne({
      key: plan.promotionKey,
      type: 'care',
      name: plan.promotionName,
      description: plan.promotionDescription,
      coupon: coupon._id,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
    return db.collection('promotions').findOne({ _id: inserted.insertedId });
  }

  await db.collection('promotions').updateOne(
    { _id: promotion._id },
    {
      $set: {
        type: 'care',
        name: plan.promotionName,
        description: plan.promotionDescription,
        coupon: coupon._id,
        enabled: true,
        updatedAt: now,
      },
    }
  );
  return db.collection('promotions').findOne({ _id: promotion._id });
}

export default {
  name: '079_init_black_tortoise_care_promotions',
  async up(db) {
    const now = new Date();
    const blackUsers = await db
      .collection('users')
      .find({ vip: new ObjectId(BLACK_VIP_ID) })
      .project({ _id: 1, vipExpiresAt: 1 })
      .toArray();

    for (const plan of GIFT_PLANS) {
      const coupon = await ensureCoupon(db, plan, now);
      const promotion = await ensurePromotion(db, plan, coupon, now);
      const expiresAt = resolveCouponExpiresAt(coupon, now);

      for (const user of blackUsers) {
        const periodKey = periodKeyForUser(user, now);

        for (let i = 1; i <= plan.count; i += 1) {
          const claimKey = `${plan.promotionKey}:${periodKey}:${i}`;
          const existingClaim = await db.collection('promotionClaims').findOne({
            user: user._id,
            claimKey,
          });
          if (existingClaim) continue;

          const ucInsert = await db.collection('userCoupons').insertOne({
            user: user._id,
            coupon: coupon._id,
            name: coupon.name,
            description: coupon.description || '',
            type: coupon.type || 'function',
            value: Number(coupon.value) || 0,
            minSpend: Number(coupon.minSpend) || 0,
            status: 'available',
            source: 'promotion',
            promotion: promotion._id,
            promotionName: promotion.name,
            issuedAt: now,
            expiresAt,
            usedAt: null,
            createdAt: now,
            updatedAt: now,
          });

          await db.collection('promotionClaims').insertOne({
            user: user._id,
            promotion: promotion._id,
            claimKey,
            userCoupon: ucInsert.insertedId,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    }
  },
};
