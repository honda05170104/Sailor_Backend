export default {
  name: '063_init_products',
  async up(db) {
    const products = db.collection('products');
    await products.createIndex({ externalId: 1 }, { unique: true });
    await products.createIndex({ category: 1, name: 1 });
    await products.createIndex({ 'variants.sku': 1 });
    await products.createIndex({ 'variants.externalId': 1 });
  },
};
