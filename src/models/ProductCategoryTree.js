import mongoose from 'mongoose';
import { DEFAULT_PRODUCT_CATEGORY_TREE } from '../data/productCategoryTree.js';

const productCategoryTreeSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    tree: {
      type: Array,
      default: [],
    },
  },
  { timestamps: true, versionKey: false }
);

productCategoryTreeSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    tree: Array.isArray(this.tree) ? this.tree : [],
    updatedAt: this.updatedAt,
  };
};

productCategoryTreeSchema.statics.getOrCreate = async function getOrCreate() {
  let doc = await this.findOne({ key: 'default' });
  if (doc) return doc;
  try {
    doc = await this.create({
      key: 'default',
      tree: DEFAULT_PRODUCT_CATEGORY_TREE,
    });
    return doc;
  } catch (error) {
    if (error?.code !== 11000) throw error;
    doc = await this.findOne({ key: 'default' });
    if (doc) return doc;
    throw error;
  }
};

export default mongoose.model('ProductCategoryTree', productCategoryTreeSchema);
