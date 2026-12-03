import { ObjectId } from 'mongodb';
import { FIRST_PET_GIFT, PET_BIRTHDAY_GIFT } from '../data/petGifts.js';

/** Stop issuing pet gift on create; keep annual birthday gift after 1 year. */
export default {
  name: '071_disable_immediate_pet_gift',
  async up(db) {
    const now = new Date();

    await db.collection('promotions').updateOne(
      { key: FIRST_PET_GIFT.key },
      {
        $set: {
          name: FIRST_PET_GIFT.promotionName,
          description: FIRST_PET_GIFT.promotionDescription,
          enabled: false,
          updatedAt: now,
        },
      }
    );

    await db.collection('coupons').updateOne(
      { _id: new ObjectId(FIRST_PET_GIFT.couponId) },
      {
        $set: {
          name: FIRST_PET_GIFT.couponName,
          description: FIRST_PET_GIFT.couponDescription,
          updatedAt: now,
        },
      }
    );

    await db.collection('promotions').updateOne(
      { key: PET_BIRTHDAY_GIFT.key },
      {
        $set: {
          name: PET_BIRTHDAY_GIFT.promotionName,
          description: PET_BIRTHDAY_GIFT.promotionDescription,
          enabled: true,
          updatedAt: now,
        },
      }
    );

    await db.collection('coupons').updateOne(
      { _id: new ObjectId(PET_BIRTHDAY_GIFT.couponId) },
      {
        $set: {
          name: PET_BIRTHDAY_GIFT.couponName,
          description: PET_BIRTHDAY_GIFT.couponDescription,
          updatedAt: now,
        },
      }
    );
  },
};
