import mongoose from 'mongoose';
import { getStoreById, toStoreJSON } from '../data/stores.js';

const employeeSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    /** Home store number. Null means the code can be used at any POS. */
    storeId: {
      type: Number,
      default: null,
      index: true,
    },
    /** Role. Null means the employee is not in a permission template yet. */
    permissionTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PermissionTemplate',
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true, versionKey: false }
);

employeeSchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isDeleted: false,
      code: { $type: 'string', $gt: '' },
    },
  }
);

employeeSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isDeleted: false,
      phone: { $type: 'string', $gt: '' },
    },
  }
);

employeeSchema.methods.toSafeJSON = function toSafeJSON() {
  const store =
    this.storeId == null ? null : toStoreJSON(getStoreById(this.storeId));
  return {
    id: this._id,
    code: this.code,
    name: this.name || '',
    phone: this.phone || '',
    storeId: this.storeId ?? null,
    store,
    permissionTemplateId: this.permissionTemplate
      ? String(this.permissionTemplate)
      : null,
    isActive: this.isActive !== false,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Employee', employeeSchema);
