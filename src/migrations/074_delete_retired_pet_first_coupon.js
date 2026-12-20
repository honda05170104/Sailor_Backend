import { ObjectId } from 'mongodb';

/**
 * Delete the retired pet-first coupon template (general, 60-day expiry).
 * It was only referenced by the disabled pet-first promotion and was never
 * issued to any member. The active pet-birthday template is untouched.
 */
const RETIRED_COUPON_ID = '7a96b19f24ebb49b9046b706';
const RETIRED_PROMOTION_KEY = 'pet-first';

export default {
  name: '074_delete_retired_pet_first_coupon',
  async up(db) {
    const now = new Date();
    const couponId = new ObjectId(RETIRED_COUPON_ID);

    const issuedCount = await db.collection('userCoupons').countDocuments({
      coupon: couponId,
    });
    if (issuedCount > 0) return;

    await db.collection('promotions').updateOne(
      { key: RETIRED_PROMOTION_KEY },
      { $set: { coupon: null, updatedAt: now } }
    );

    await db.collection('coupons').deleteOne({ _id: couponId });
  },
};
