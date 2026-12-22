import { ObjectId } from 'mongodb';

/**
 * Restore dedicated birthday coupon templates for birthday-gold and birthday-black
 * promotions, re-enable those coupon templates, and update currently available
 * birthday promotion userCoupons back to the birthday coupon template.
 */
const TIER_GIFTS = [
  {
    tierName: '金卡',
    birthdayKey: 'birthday-gold',
    promotionName: '金卡生日禮',
    birthdayCouponId: '7a96b19f24ebb49b9046b705',
  },
  {
    tierName: '黑卡',
    birthdayKey: 'birthday-black',
    promotionName: '黑卡生日禮',
    birthdayCouponId: '7a96b19f24ebb49b9046b703',
  },
];

export default {
  name: '075_birthday_gifts_use_birthday_coupons',
  async up(db) {
    const now = new Date();

    for (const tier of TIER_GIFTS) {
      const birthdayCouponObjectId = new ObjectId(tier.birthdayCouponId);

      await db.collection('coupons').updateOne(
        { _id: birthdayCouponObjectId },
        { $set: { enabled: true, updatedAt: now } }
      );

      const birthdayCoupon = await db.collection('coupons').findOne({
        _id: birthdayCouponObjectId,
      });
      if (!birthdayCoupon) continue;

      const value = Number(birthdayCoupon.value) || 0;
      const money = value.toLocaleString('zh-TW');

      await db.collection('promotions').updateOne(
        { key: tier.birthdayKey },
        {
          $set: {
            coupon: birthdayCouponObjectId,
            description: `${tier.tierName}會員生日當月 1 號凌晨自動發放 ${money} 元優惠券，每年一次。`,
            updatedAt: now,
          },
        }
      );

      await db.collection('userCoupons').updateMany(
        {
          source: 'promotion',
          promotionName: tier.promotionName,
          status: 'available',
        },
        {
          $set: {
            coupon: birthdayCouponObjectId,
            name: birthdayCoupon.name,
            description: birthdayCoupon.description || '',
            type: birthdayCoupon.type || 'amount',
            value: Number(birthdayCoupon.value) || 0,
            minSpend: Number(birthdayCoupon.minSpend) || 0,
            updatedAt: now,
          },
        }
      );
    }
  },
};
