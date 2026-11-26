export default {
  name: '064_init_inventory',
  async up(db) {
    const inventory = db.collection('inventories');
    await inventory.createIndex({ variantExternalId: 1, storeId: 1 }, { unique: true });
    await inventory.createIndex({ productId: 1, storeId: 1 });

    const movements = db.collection('stockmovements');
    await movements.createIndex({ variantExternalId: 1, storeId: 1, createdAt: -1 });
    await movements.createIndex({ productId: 1, createdAt: -1 });
    await movements.createIndex({ transferId: 1 });
  },
};
