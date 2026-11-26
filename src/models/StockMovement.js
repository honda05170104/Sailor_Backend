import mongoose from 'mongoose';

export const STOCK_MOVEMENT_TYPES = Object.freeze([
  'inbound',
  'transfer',
  'sale',
  'adjust',
]);

/** Append-only reason for a quantity change at one store. */
const stockMovementSchema = new mongoose.Schema(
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
    storeId: {
      type: Number,
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: STOCK_MOVEMENT_TYPES,
    },
    /** Signed change at storeId. Inbound and transfer-in are positive. */
    quantity: {
      type: Number,
      required: true,
    },
    /** Shared by the two rows of one transfer. */
    transferId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    /** The other store on a transfer. */
    counterStoreId: {
      type: Number,
      default: null,
    },
    employeeCode: {
      type: String,
      trim: true,
      default: '',
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true, versionKey: false }
);

stockMovementSchema.index({ variantExternalId: 1, storeId: 1, createdAt: -1 });
stockMovementSchema.index({ productId: 1, createdAt: -1 });
stockMovementSchema.index({ transferId: 1 });

stockMovementSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    variantExternalId: this.variantExternalId,
    productId: this.productId,
    storeId: this.storeId,
    type: this.type,
    quantity: this.quantity,
    transferId: this.transferId,
    counterStoreId: this.counterStoreId,
    employeeCode: this.employeeCode || '',
    note: this.note || '',
    createdAt: this.createdAt,
  };
};

export default mongoose.model('StockMovement', stockMovementSchema);
