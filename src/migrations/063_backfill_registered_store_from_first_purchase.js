import { listStores } from '../data/stores.js';

const NON_SPEND = ['後台調整', '點數兌換', '點數回饋', 'VIP回饋'];

/** Fill missing registeredStore from the member's first POS purchase store. */
export default {
  name: '063_backfill_registered_store_from_first_purchase',
  async up(db) {
    const storeIdByBranch = new Map(
      listStores().map((store) => [String(store.id), store.storeId])
    );

    const users = await db
      .collection('users')
      .find({
        $or: [{ registeredStore: null }, { registeredStore: { $exists: false } }],
      })
      .project({ _id: 1 })
      .toArray();
    if (!users.length) return;

    const firstPurchases = await db
      .collection('transactions')
      .aggregate([
        {
          $match: {
            user: { $in: users.map((user) => user._id) },
            source: { $nin: NON_SPEND },
          },
        },
        {
          $addFields: {
            saleAt: { $ifNull: ['$orderedAt', '$createdAt'] },
          },
        },
        { $sort: { saleAt: 1, _id: 1 } },
        {
          $group: {
            _id: '$user',
            firstBranch: { $first: '$branch' },
          },
        },
      ])
      .toArray();

    const ops = [];
    for (const row of firstPurchases) {
      const storeId = storeIdByBranch.get(String(row.firstBranch));
      if (!storeId || storeId === 9) continue;
      ops.push({
        updateOne: {
          filter: {
            _id: row._id,
            $or: [
              { registeredStore: null },
              { registeredStore: { $exists: false } },
            ],
          },
          update: { $set: { registeredStore: storeId } },
        },
      });
    }

    if (ops.length) {
      await db.collection('users').bulkWrite(ops);
    }
  },
};
