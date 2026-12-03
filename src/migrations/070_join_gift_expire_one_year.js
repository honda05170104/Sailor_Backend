import { ObjectId } from 'mongodb';
import { vipGiftPromotion } from '../data/vips.js';
import { resolveCouponExpiresAt } from '../services/coupons.js';

const JOIN_COUPON_ID = '7a96b19f24ebb49b9046b701';

/** Join gift validity: 60 days → 1 year; backfill issued coupons from issuedAt. */
export default {
  name: '070_join_gift_expire_one_year',
  async up(db) {
    const now = new Date();
    const gift = vipGiftPromotion('join');
    const expireDays = Number(gift?.expireDays) || 365;

    await db.collection('coupons').updateOne(
      { _id: new ObjectId(JOIN_COUPON_ID) },
      {
        $set: {
          expiryMode: 'relative',
          expireDays,
          updatedAt: now,
        },
      }
    );

    const promo = await db.collection('promotions').findOne({ key: 'join' });
    const filter = {
      $or: [
        ...(promo?._id ? [{ promotion: promo._id }] : []),
        { name: /入會禮/ },
        { promotionName: /入會禮/ },
      ],
    };

    const docs = await db
      .collection('userCoupons')
      .find(filter)
      .project({ issuedAt: 1, createdAt: 1, status: 1, expiresAt: 1 })
      .toArray();

    let updated = 0;
    let revived = 0;

    for (const doc of docs) {
      const issuedAt = doc.issuedAt || doc.createdAt || now;
      const expiresAt = resolveCouponExpiresAt(
        { expiryMode: 'relative', expireDays },
        new Date(issuedAt)
      );
      if (!expiresAt) continue;

      const nextStatus =
        doc.status === 'used'
          ? 'used'
          : expiresAt.getTime() < now.getTime()
            ? 'expired'
            : 'available';

      if (doc.status === 'expired' && nextStatus === 'available') {
        revived += 1;
      }

      await db.collection('userCoupons').updateOne(
        { _id: doc._id },
        {
          $set: {
            expiresAt,
            status: nextStatus,
            updatedAt: now,
          },
        }
      );
      updated += 1;
    }

    console.log(
      `[070] join gift expireDays=${expireDays}, userCoupons updated=${updated}, revived=${revived}`
    );
  },
};
