import mongoose from 'mongoose';

/** On-hand quantity for one variant at one store. A missing row means zero. */
const inventorySchema = new mongoose.Schema(
  {
    variantExternalId: {
      type: String,
      required: true,
      trim: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    /** Matches stores.js storeId, 1–8. */
    storeId: {
      type: Number,
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true, versionKey: false }
);

inventorySchema.index({ variantExternalId: 1, storeId: 1 }, { unique: true });
inventorySchema.index({ productId: 1, storeId: 1 });

inventorySchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    variantExternalId: this.variantExternalId,
    productId: this.productId,
    storeId: this.storeId,
    quantity: this.quantity,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Inventory', inventorySchema);
