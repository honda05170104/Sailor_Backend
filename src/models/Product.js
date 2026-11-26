import mongoose from 'mongoose';

const variantSchema = new mongoose.Schema(
  {
    externalId: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
      default: '',
    },
    sku: {
      type: String,
      trim: true,
      default: '',
    },
    price: {
      type: Number,
      default: 0,
    },
    barcode: {
      type: String,
      trim: true,
      default: '',
    },
    optionType: {
      type: String,
      trim: true,
      default: '',
    },
    optionValue: {
      type: String,
      trim: true,
      default: '',
    },
    tags: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    /** SimPOS product UUID. Re-import updates this document. */
    externalId: {
      type: String,
      required: true,
      trim: true,
    },
    handle: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      default: '',
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    variants: {
      type: [variantSchema],
      default: [],
    },
  },
  { timestamps: true, versionKey: false }
);

productSchema.index({ externalId: 1 }, { unique: true });
productSchema.index({ category: 1, name: 1 });
productSchema.index({ 'variants.sku': 1 });
productSchema.index({ 'variants.externalId': 1 });

function pricesOf(product) {
  return (product.variants || [])
    .map((variant) => variant.price)
    .filter((price) => Number.isFinite(price));
}

function skusOf(product) {
  return (product.variants || [])
    .map((variant) => String(variant.sku || '').trim())
    .filter(Boolean);
}

productSchema.methods.toListJSON = function toListJSON() {
  const prices = pricesOf(this);
  const skus = skusOf(this);
  const variants = this.variants || [];
  const only = variants.length === 1 ? variants[0] : null;
  return {
    id: this._id,
    category: this.category || '',
    name: this.name,
    variantCount: variants.length,
    variantName: only ? only.name || only.optionValue || '' : '',
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    sku: skus.length === 1 ? skus[0] : '',
    skuCount: skus.length,
  };
};

productSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    externalId: this.externalId,
    handle: this.handle || '',
    category: this.category || '',
    name: this.name,
    description: this.description || '',
    variants: (this.variants || []).map((variant) => ({
      id: variant._id,
      externalId: variant.externalId,
      name: variant.name || '',
      sku: variant.sku || '',
      price: variant.price ?? 0,
      barcode: variant.barcode || '',
      optionType: variant.optionType || '',
      optionValue: variant.optionValue || '',
      tags: variant.tags || [],
      isActive: variant.isActive !== false,
    })),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Product', productSchema);
