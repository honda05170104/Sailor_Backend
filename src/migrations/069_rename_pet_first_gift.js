import { ObjectId } from 'mongodb';
import { FIRST_PET_GIFT } from '../data/petGifts.js';

/** Rename 寵物資料禮 display copy to 寵物生日禮. */
export default {
  name: '069_rename_pet_first_gift',
  async up(db) {
    const now = new Date();
    const gift = FIRST_PET_GIFT;

    await db.collection('coupons').updateOne(
      { _id: new ObjectId(gift.couponId) },
      {
        $set: {
          name: gift.couponName,
          description: gift.couponDescription,
          updatedAt: now,
        },
      }
    );

    await db.collection('promotions').updateOne(
      { key: gift.key },
      {
        $set: {
          name: gift.promotionName,
          description: gift.promotionDescription,
          updatedAt: now,
        },
      }
    );

    await db.collection('usercoupons').updateMany(
      {
        $or: [
          { name: '寵物資料禮｜折抵 $100' },
          { promotionName: '寵物資料禮' },
        ],
      },
      {
        $set: {
          name: gift.couponName,
          description: gift.couponDescription,
          promotionName: gift.promotionName,
          updatedAt: now,
        },
      }
    );
  },
};
