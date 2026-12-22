/**
 * Audit members who should upgrade when VIP spend uses pre-discount
 * (positive item subtotals) instead of paid totalAmount.
 *
 * Usage (on server): node scripts/audit-vip-pre-discount.js
 */
import 'dotenv/config';
import mongoose from 'mongoose';

const GOLD = '6a96b19f24ebb49b9046b617';
const BLACK = '6a96b19f24ebb49b9046b618';
const NON = new Set(['後台調整', '點數兌換', '點數回饋', 'VIP回饋']);

function qualify(txn) {
  let positive = 0;
  for (const item of txn.items || []) {
    const sub = Number(item?.subtotal);
    if (Number.isFinite(sub) && sub > 0) positive += sub;
  }
  if (positive > 0) return positive;
  return Math.max(0, Number(txn.totalAmount) || 0);
}

function vipForSpend(year, single) {
  if (year >= 10000 || single >= 8888) return 'black';
  if (year >= 4888 || single >= 2888) return 'gold';
  return 'normal';
}

const rank = { normal: 1, gold: 2, black: 3 };

async function main() {
  await mongoose.connect(
    process.env.MONGODB_URI,
    process.env.DB_NAME ? { dbName: process.env.DB_NAME } : undefined
  );
  const db = mongoose.connection.db;
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);

  const users = await db
    .collection('users')
    .find({})
    .project({ displayName: 1, mobile: 1, vip: 1, totalSpend: 1 })
    .toArray();

  const missed = [];

  for (const user of users) {
    const vipId = String(user.vip || '');
    const current =
      vipId === BLACK ? 'black' : vipId === GOLD ? 'gold' : 'normal';

    const txns = await db
      .collection('transactions')
      .find({
        user: user._id,
        source: { $nin: [...NON] },
        $expr: {
          $and: [
            { $gte: [{ $ifNull: ['$orderedAt', '$createdAt'] }, since] },
            { $lte: [{ $ifNull: ['$orderedAt', '$createdAt'] }, new Date()] },
          ],
        },
      })
      .project({ orderNo: 1, totalAmount: 1, items: 1, orderedAt: 1 })
      .toArray();

    let yearQualify = 0;
    let yearPaid = 0;
    let maxSingle = 0;
    let maxPaid = 0;
    let best = null;

    for (const t of txns) {
      const q = qualify(t);
      const paid = Math.max(0, Number(t.totalAmount) || 0);
      yearQualify += q;
      yearPaid += paid;
      if (q > maxSingle) {
        maxSingle = q;
        best = {
          orderNo: t.orderNo,
          qualify: Math.round(q),
          paid: Math.round(paid),
          discounts: (t.items || [])
            .filter((i) => Number(i.subtotal) < 0)
            .map((i) => `${i.name}:${i.subtotal}`),
        };
      }
      if (paid > maxPaid) maxPaid = paid;
    }

    const earned = vipForSpend(yearQualify, maxSingle);
    const earnedByPaid = vipForSpend(yearPaid, maxPaid);
    if (rank[earned] <= rank[current]) continue;

    missed.push({
      id: String(user._id),
      name: user.displayName || '',
      mobile: user.mobile || '',
      current,
      earned,
      earnedByPaid,
      yearQualify: Math.round(yearQualify),
      yearPaid: Math.round(yearPaid),
      maxSingle: Math.round(maxSingle),
      maxPaid: Math.round(maxPaid),
      best,
      onlyFixedByGross: rank[earned] > rank[earnedByPaid],
    });
  }

  missed.sort((a, b) => b.maxSingle - a.maxSingle || b.yearQualify - a.yearQualify);

  const byGross = missed.filter((m) => m.onlyFixedByGross);
  const near = missed.filter((m) => m.maxSingle >= 2888 && m.maxPaid < 2888);

  process.stdout.write(
    `${JSON.stringify(
      {
        users: users.length,
        missedUpgrades: missed.length,
        onlyFixedByPreDiscount: byGross.length,
        singleGrossGe2888PaidLt2888: near.length,
        missed,
      },
      null,
      2
    )}\n`
  );

  await mongoose.disconnect();
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exit(1);
});
