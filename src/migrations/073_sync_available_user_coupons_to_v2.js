import { ObjectId } from 'mongodb';

/**
 * Sync all currently available (unexpired) userCoupons from legacy names /
 * retired birthday coupon templates onto the current v2 coupon templates:
 * - 入會禮 → 入會禮｜折抵 $50
 * - 金卡升等禮 / 金卡生日禮 → 金卡升等禮｜折抵 $100
 * - 黑卡升等禮 / 黑卡生日禮 → 黑卡升等禮｜折抵 $200
 * Used and expired historical records are left untouched.
 */
const MAPPINGS = [
  {
    targetCouponId: '7a96b19f24ebb49b9046b701',
    sourceCouponIds: ['7a96b19f24ebb49b9046b701'],
  },
  {
    targetCouponId: '7a96b19f24ebb49b9046b702',
    sourceCouponIds: ['7a96b19f24ebb49b9046b702', '7a96b19f24ebb49b9046b705'],
  },
  {
    targetCouponId: '7a96b19f24ebb49b9046b704',
    sourceCouponIds: ['7a96b19f24ebb49b9046b704', '7a96b19f24ebb49b9046b703'],
  },
];

export default {
  name: '073_sync_available_user_coupons_to_v2',
  async up(db) {
    const now = new Date();
    const coupons = db.collection('coupons');
    const userCoupons = db.collection('userCoupons');

    for (const mapping of MAPPINGS) {
      const targetId = new ObjectId(mapping.targetCouponId);
      const target = await coupons.findOne({ _id: targetId });
      if (!target) continue;

      const sourceIds = mapping.sourceCouponIds.map((id) => new ObjectId(id));
      await userCoupons.updateMany(
        {
          status: 'available',
          coupon: { $in: sourceIds },
          $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
          $and: [
            {
              $or: [
                { coupon: { $ne: targetId } },
                { name: { $ne: target.name } },
                { value: { $ne: target.value } },
              ],
            },
          ],
        },
        {
          $set: {
            coupon: targetId,
            name: target.name,
            description: target.description || '',
            type: target.type || 'amount',
            value: target.value,
            minSpend: target.minSpend || 0,
            updatedAt: now,
          },
        }
      );
    }
  },
};
