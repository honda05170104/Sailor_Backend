import mongoose from 'mongoose';
import {
  AUTH_SCOPE_KEYS,
  emptyAuthScope,
  normalizeAuthScope,
} from '../constants/permissions.js';

const authScopeSchema = new mongoose.Schema(
  Object.fromEntries(
    AUTH_SCOPE_KEYS.map((key) => [
      key,
      { type: Boolean, default: false, required: true },
    ])
  ),
  { _id: false }
);

const permissionTemplateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      required: true,
      unique: true,
      maxlength: 50,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
    bgColor: {
      type: String,
      trim: true,
      default: '#000000',
      validate: {
        validator(v) {
          return /^#[0-9A-Fa-f]{6}$/.test(v || '');
        },
        message: '色碼格式須為 HEX（例如 #2f6bff）',
      },
    },
    /** Bypass all authScope checks when true. Not exposed for client edits of other templates. */
    isSuperUser: {
      type: Boolean,
      default: false,
      index: true,
    },
    authScope: {
      type: authScopeSchema,
      default: () => emptyAuthScope(false),
    },
  },
  { timestamps: true, versionKey: false }
);

permissionTemplateSchema.pre('validate', function normalizeScope(next) {
  this.authScope = normalizeAuthScope(this.authScope || {});
  if (this.isSuperUser) {
    this.authScope = emptyAuthScope(true);
  }
  next();
});

permissionTemplateSchema.methods.toSafeJSON = function toSafeJSON({
  includeSuperUserFlag = false,
} = {}) {
  const json = {
    id: this._id,
    name: this.name,
    description: this.description || '',
    bgColor: this.bgColor || '#000000',
    authScope: normalizeAuthScope(this.authScope || {}),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
  if (includeSuperUserFlag) {
    json.isSuperUser = this.isSuperUser === true;
  }
  return json;
};

export default mongoose.model('PermissionTemplate', permissionTemplateSchema);
