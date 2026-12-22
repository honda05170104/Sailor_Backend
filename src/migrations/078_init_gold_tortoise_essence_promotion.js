import { ObjectId } from 'mongodb';
import { resolveCouponExpiresAt } from '../services/coupons.js';

/**
 * Initialize the gold-card annual tortoise essence care promotion (4 coupons per membership year)
 * and backfill the current membership year's 4 coupons for existing gold members.
 */
const GOLD_VIP_ID = '6a96b19f24ebb49b9046b617';
const PROMOTION_KEY = 'tortoise-essence-gold';
const PROMOTION_NAME = '金卡年度陸龜護理禮';
const PROMOTION_DESCRIPTION =
  '金卡會員升等當下與每年續卡週年日自動發放 4 張陸龜保濕精華護理券，效期 365 天。';
const COUPON_NAME = '陸龜保濕精華護理';
const GIFT_COUNT = 4;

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

export default {
  name: '078_init_gold_tortoise_essence_promotion',
  async up(db) {
    const now = new Date();

    let coupon = await db.collection('coupons').findOne({
      name: COUPON_NAME,
    });

    if (!coupon) {
      const inserted = await db.collection('coupons').insertOne({
        name: COUPON_NAME,
        description: '憑券可兌換陸龜保濕精華護理服務，無金額折抵。',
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
      coupon = await db.collection('coupons').findOne({ _id: inserted.insertedId });
    }

    let promotion = await db.collection('promotions').findOne({
      key: PROMOTION_KEY,
    });

    if (!promotion) {
      const inserted = await db.collection('promotions').insertOne({
        key: PROMOTION_KEY,
        type: 'care',
        name: PROMOTION_NAME,
        description: PROMOTION_DESCRIPTION,
        coupon: coupon._id,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      });
      promotion = await db.collection('promotions').findOne({ _id: inserted.insertedId });
    } else {
      await db.collection('promotions').updateOne(
        { _id: promotion._id },
        {
          $set: {
            type: 'care',
            name: PROMOTION_NAME,
            description: PROMOTION_DESCRIPTION,
            coupon: coupon._id,
            enabled: true,
            updatedAt: now,
          },
        }
      );
      promotion = await db.collection('promotions').findOne({ _id: promotion._id });
    }

    const goldUsers = await db
      .collection('users')
      .find({ vip: new ObjectId(GOLD_VIP_ID) })
      .project({ _id: 1, vipExpiresAt: 1 })
      .toArray();

    const expiresAt = resolveCouponExpiresAt(coupon, now);

    for (const user of goldUsers) {
      const periodKey = periodKeyForUser(user, now);

      for (let i = 1; i <= GIFT_COUNT; i += 1) {
        const claimKey = `${PROMOTION_KEY}:${periodKey}:${i}`;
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
  },
};
