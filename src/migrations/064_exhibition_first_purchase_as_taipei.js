const EXHIBITION = '334d942e5f98e6585ea1b74c';
const TAIPEI_STORE_ID = 1;
const NON_SPEND = ['後台調整', '點數兌換', '點數回饋', 'VIP回饋'];

/** Treat first purchase at 展覽 as Taipei Datong for registeredStore. */
export default {
  name: '064_exhibition_first_purchase_as_taipei',
  async up(db) {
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

    const ids = firstPurchases
      .filter((row) => String(row.firstBranch) === EXHIBITION)
      .map((row) => row._id);
    if (!ids.length) return;

    await db.collection('users').updateMany(
      {
        _id: { $in: ids },
        $or: [{ registeredStore: null }, { registeredStore: { $exists: false } }],
      },
      { $set: { registeredStore: TAIPEI_STORE_ID } }
    );
  },
};
