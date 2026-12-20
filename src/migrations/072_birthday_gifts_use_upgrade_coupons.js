import { ObjectId } from 'mongodb';

/**
 * Birthday gifts reuse the tier upgrade coupon template:
 * birthday-gold → 金卡升等禮｜折抵 $100, birthday-black → 黑卡升等禮｜折抵 $200.
 * The dedicated birthday coupon templates are disabled (kept for issued history).
 */
const TIER_GIFTS = [
  {
    tierName: '金卡',
    birthdayKey: 'birthday-gold',
    upgradeCouponId: '7a96b19f24ebb49b9046b702',
    birthdayCouponId: '7a96b19f24ebb49b9046b705',
  },
  {
    tierName: '黑卡',
    birthdayKey: 'birthday-black',
    upgradeCouponId: '7a96b19f24ebb49b9046b704',
    birthdayCouponId: '7a96b19f24ebb49b9046b703',
  },
];

export default {
  name: '072_birthday_gifts_use_upgrade_coupons',
  async up(db) {
    const now = new Date();

    for (const tier of TIER_GIFTS) {
      const upgradeCoupon = await db.collection('coupons').findOne({
        _id: new ObjectId(tier.upgradeCouponId),
      });
      if (!upgradeCoupon) continue;

      const value = Number(upgradeCoupon.value) || 0;
      const money = value.toLocaleString('zh-TW');

      await db.collection('promotions').updateOne(
        { key: tier.birthdayKey },
        {
          $set: {
            coupon: new ObjectId(tier.upgradeCouponId),
            description: `${tier.tierName}會員生日當月 1 號凌晨自動發放 ${money} 元優惠券，每年一次（共用${tier.tierName}升等禮優惠券）。`,
            updatedAt: now,
          },
        }
      );

      await db.collection('coupons').updateOne(
        { _id: new ObjectId(tier.birthdayCouponId) },
        { $set: { enabled: false, updatedAt: now } }
      );
    }
  },
};
