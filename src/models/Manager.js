import mongoose from 'mongoose';
import crypto from 'crypto';
import { getStoreById, toStoreJSON } from '../data/stores.js';

const MANAGER_TYPES = ['superuser', 'owner', 'staff'];
const ACCOUNT_KINDS = ['hq', 'store'];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;

  const [salt, hash] = stored.split(':');
  const next = crypto.scryptSync(password, salt, 64).toString('hex');

  if (hash.length !== next.length) return false;
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(next, 'hex'));
}

const managerSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      lowercase: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    name: {
      type: String,
      trim: true,
      default: '',
    },
    /** Legacy label; authorization uses permissionTemplateId. */
    type: {
      type: String,
      enum: MANAGER_TYPES,
      required: true,
      index: true,
    },
    /** hq = 總部後台；store = 這間門市的 POS 登入。 */
    accountKind: {
      type: String,
      enum: ACCOUNT_KINDS,
      default: 'hq',
      index: true,
    },
    /** Set when accountKind is store. Matches stores.js storeId. */
    storeId: {
      type: Number,
      default: null,
    },
    /** Legacy person-account staff code. Store POS uses Employee instead. */
    code: {
      type: String,
      trim: true,
      default: '',
    },
    permissionTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PermissionTemplate',
      default: null,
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

managerSchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: { code: { $type: 'string', $gt: '' } },
  }
);

managerSchema.index(
  { storeId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      accountKind: 'store',
      isDeleted: false,
      storeId: { $type: 'number' },
    },
  }
);

managerSchema.methods.setPassword = function setPassword(password) {
  this.passwordHash = hashPassword(password);
};

managerSchema.methods.verifyPassword = function verifyPasswordFn(password) {
  return verifyPassword(password, this.passwordHash);
};

managerSchema.methods.toSafeJSON = function toSafeJSON() {
  const template =
    this.permissionTemplate && typeof this.permissionTemplate.toSafeJSON === 'function'
      ? this.permissionTemplate.toSafeJSON({ includeSuperUserFlag: true })
      : this.permissionTemplate
        ? { id: this.permissionTemplate }
        : null;

  const store =
    this.accountKind === 'store' ? toStoreJSON(getStoreById(this.storeId)) : null;

  return {
    id: this._id,
    username: this.username,
    name: this.name,
    type: this.type,
    accountKind: this.accountKind || 'hq',
    storeId: this.storeId ?? null,
    store,
    code: this.code || '',
    permissionTemplate: template,
    isDeleted: this.isDeleted === true,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export { MANAGER_TYPES, ACCOUNT_KINDS };
export default mongoose.model('Manager', managerSchema);
