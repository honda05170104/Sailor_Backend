import { ObjectId } from 'mongodb';
import { FIRST_PET_GIFT } from '../data/petGifts.js';

/** Seed one-time 100-yuan coupon for first pet profile (birthday) completion. */
export default {
  name: '065_init_pet_first_gift',
  async up(db) {
    const now = new Date();
    const gift = FIRST_PET_GIFT;

    await db.collection('coupons').updateOne(
      { _id: new ObjectId(gift.couponId) },
      {
        $set: {
          name: gift.couponName,
          description: gift.couponDescription,
          type: 'amount',
          value: gift.amount,
          minSpend: 0,
          category: 'general',
          expiryMode: 'relative',
          expireDays: gift.expireDays,
          startsAt: null,
          endsAt: null,
          enabled: true,
          updatedAt: now,
        },
        $setOnInsert: {
          createdAt: now,
        },
      },
      { upsert: true }
    );

    const existing = await db.collection('promotions').findOne({
      $or: [{ key: gift.key }, { _id: new ObjectId(gift.promotionId) }],
    });

    if (existing) {
      await db.collection('promotions').updateOne(
        { _id: existing._id },
        {
          $set: {
            key: gift.key,
            type: gift.type,
            name: gift.promotionName,
            description: gift.promotionDescription,
            coupon: new ObjectId(gift.couponId),
            enabled: true,
            updatedAt: now,
          },
        }
      );
      return;
    }

    await db.collection('promotions').insertOne({
      _id: new ObjectId(gift.promotionId),
      key: gift.key,
      type: gift.type,
      name: gift.promotionName,
      description: gift.promotionDescription,
      coupon: new ObjectId(gift.couponId),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
  },
};
