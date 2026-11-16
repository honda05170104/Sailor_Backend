import mongoose from 'mongoose';
import crypto from 'crypto';

const MANAGER_TYPES = ['superuser', 'owner', 'staff'];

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
    /** Floor / POS staff code for sales attribution. */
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

  return {
    id: this._id,
    username: this.username,
    name: this.name,
    type: this.type,
    code: this.code || '',
    permissionTemplate: template,
    isDeleted: this.isDeleted === true,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export { MANAGER_TYPES };
export default mongoose.model('Manager', managerSchema);
