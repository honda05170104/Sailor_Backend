import { ObjectId } from 'mongodb';

/**
 * Remove the disabled legacy immediate pet-first promotion.
 * This promotion is unbound and unused; the active pet birthday promotion remains.
 */
const PET_FIRST_PROMOTION_ID = '7a96b19f24ebb49b9046b717';

export default {
  name: '076_delete_disabled_pet_first_promotion',
  async up(db) {
    const promotionId = new ObjectId(PET_FIRST_PROMOTION_ID);
    const promotion = await db.collection('promotions').findOne({
      _id: promotionId,
      enabled: false,
    });
    if (!promotion) return;

    const claims = await db.collection('promotionClaims').countDocuments({
      promotion: promotionId,
    });
    const issuedCoupons = await db.collection('userCoupons').countDocuments({
      promotion: promotionId,
    });
    if (claims > 0 || issuedCoupons > 0) return;

    await db.collection('promotions').deleteOne({ _id: promotionId });
  },
};
