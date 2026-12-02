import { DEFAULT_PRODUCT_CATEGORY_TREE } from '../data/productCategoryTree.js';

export default {
  name: '065_product_category_tree',
  async up(db) {
    const collection = db.collection('productcategorytrees');
    await collection.createIndex({ key: 1 }, { unique: true });
    const existing = await collection.findOne({ key: 'default' });
    if (existing) return;
    await collection.insertOne({
      key: 'default',
      tree: DEFAULT_PRODUCT_CATEGORY_TREE,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  },
};
