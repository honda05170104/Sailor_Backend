import crypto from 'crypto';
import mongoose from 'mongoose';
import Manager from '../../models/Manager.js';
import PermissionTemplate from '../../models/PermissionTemplate.js';
import Token from '../../models/Token.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { getStoreById, listStores } from '../../data/stores.js';
import {
  DEFAULT_PERMISSION_TEMPLATES,
  TYPE_TO_TEMPLATE_NAME,
  normalizeAuthScope,
} from '../../constants/permissions.js';
import { backfillEmployeesFromManagers } from './employee.service.js';
import { MANAGER_TYPES } from '../../models/Manager.js';
import {
  buildMePayload,
  findPermissionTemplateById,
  normalizePermissionTemplateId,
} from '../../utils/managerPermission.js';

const PASSWORD_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomPassword(length = 10) {
  const bytes = crypto.randomBytes(length);
  let password = '';
  for (let i = 0; i < length; i += 1) {
    password += PASSWORD_ALPHABET[bytes[i] % PASSWORD_ALPHABET.length];
  }
  return password;
}

async function issueManagerToken(manager) {
  const tokenDoc = await Token.create({
    token: crypto.randomBytes(32).toString('hex'),
    issuedAt: new Date(),
    manager: manager._id,
  });

  return tokenDoc.token;
}

export async function ensureDefaultTemplates() {
  const byName = new Map();
  for (const seed of DEFAULT_PERMISSION_TEMPLATES) {
    let doc = await PermissionTemplate.findOne({ name: seed.name });
    if (!doc) {
      doc = await PermissionTemplate.create({
        name: seed.name,
        description: seed.description,
        isSuperUser: seed.isSuperUser,
        authScope: normalizeAuthScope(seed.authScope),
      });
    }
    byName.set(seed.name, doc);
  }
  return byName;
}

export async function ensureBootstrapManager() {
  const templates = await ensureDefaultTemplates();

  const count = await Manager.countDocuments({ isDeleted: { $ne: true } });
  if (count > 0) {
    // Backfill template for any manager still missing one.
    const managers = await Manager.find({
      $or: [
        { permissionTemplate: null },
        { permissionTemplate: { $exists: false } },
      ],
    });
    for (const manager of managers) {
      if (manager.accountKind === 'store' || manager.type === 'superuser') continue;
      const name =
        TYPE_TO_TEMPLATE_NAME[manager.type] || TYPE_TO_TEMPLATE_NAME.staff;
      const template = templates.get(name);
      if (!template) continue;
      manager.permissionTemplate = template._id;
      await manager.save();
    }
    await ensureStoreAccounts();
    await backfillEmployeesFromManagers();
    return;
  }

  const username = (process.env.MANAGER_BOOTSTRAP_USERNAME || 'admin').toLowerCase();
  const password = process.env.MANAGER_BOOTSTRAP_PASSWORD || 'sailor1015';

  const manager = new Manager({
    username,
    name: 'Superuser',
    type: 'superuser',
    code: 'S000',
    permissionTemplate: null,
  });
  manager.setPassword(password);
  await manager.save();

  console.log(`Bootstrap manager created: ${username}`);
  await ensureStoreAccounts();
  await backfillEmployeesFromManagers();
}

export async function removeBuiltinPermissionTemplates() {
  const templates = await PermissionTemplate.find({
    $or: [{ name: { $in: ['門市', '最高權限'] } }, { isSuperUser: true }],
  });
  if (!templates.length) {
    await Manager.updateMany(
      { $or: [{ accountKind: 'store' }, { type: 'superuser' }] },
      { $set: { permissionTemplate: null } },
    );
    return;
  }
  await Manager.updateMany(
    {
      $or: [
        { permissionTemplate: { $in: templates.map((template) => template._id) } },
        { accountKind: 'store' },
        { type: 'superuser' },
      ],
    },
    { $set: { permissionTemplate: null } },
  );
  await PermissionTemplate.deleteMany({
    _id: { $in: templates.map((template) => template._id) },
  });
}

export async function ensureStoreAccounts() {
  await removeBuiltinPermissionTemplates();

  const password =
    process.env.POS_STORE_PASSWORD ||
    process.env.MANAGER_BOOTSTRAP_PASSWORD ||
    'sailor1015';

  for (const store of listStores()) {
    const existing = await Manager.findOne({
      accountKind: 'store',
      storeId: store.storeId,
      isDeleted: { $ne: true },
    }).select('_id');
    if (existing) continue;

    const username = `pos-${store.storeId}`;
    const taken = await Manager.findOne({ username }).select('_id');
    if (taken) {
      console.warn(`POS username ${username} is already used; skipped ${store.name}`);
      continue;
    }

    const manager = new Manager({
      username,
      name: store.name,
      type: 'staff',
      accountKind: 'store',
      storeId: store.storeId,
      code: '',
      permissionTemplate: null,
    });
    manager.setPassword(password);
    await manager.save();
    console.log(`Store POS account created: ${username} (${store.name})`);
  }
}

export async function login({ username, password } = {}) {
  if (!username) {
    throw new AppError(
      { field: 'username', message: 'username is required' },
      ErrorCode.BAD_REQUEST
    );
  }

  if (!password) {
    throw new AppError(
      { field: 'password', message: 'password is required' },
      ErrorCode.BAD_REQUEST
    );
  }

  const manager = await Manager.findOne({
    username: String(username).trim().toLowerCase(),
    isDeleted: { $ne: true },
  }).select('+passwordHash');

  if (!manager || !manager.verifyPassword(password)) {
    throw new AppError('帳號或密碼錯誤', ErrorCode.UNAUTHORIZED);
  }

  const builtIn =
    manager.accountKind === 'store' || manager.type === 'superuser';
  if (!builtIn && !manager.permissionTemplate) {
    throw new AppError('您沒有權限', ErrorCode.UNAUTHORIZED);
  }

  const template = builtIn
    ? null
    : await findPermissionTemplateById(manager.permissionTemplate);
  if (!builtIn && !template) {
    throw new AppError('您沒有權限', ErrorCode.UNAUTHORIZED);
  }

  const token = await issueManagerToken(manager);

  return {
    token,
    ...buildMePayload(manager, template),
  };
}

export async function logout(manager, token) {
  if (token) {
    await Token.deleteOne({ token, manager: manager._id });
  } else {
    await Token.deleteMany({ manager: manager._id });
  }
  return null;
}

export async function getMe(manager) {
  if (manager.accountKind === 'store' || manager.type === 'superuser') {
    return buildMePayload(manager, null);
  }
  const template = await findPermissionTemplateById(manager.permissionTemplate);
  if (!template) {
    throw new AppError('您沒有權限', ErrorCode.UNAUTHORIZED);
  }
  return buildMePayload(manager, template);
}

function inferTypeFromTemplate(template) {
  if (template?.isSuperUser) return 'superuser';
  if (template?.name === '店長') return 'owner';
  if (template?.name === '店員') return 'staff';
  return 'staff';
}

function parseAccountKind(value, fallback = 'hq') {
  const kind = String(value || fallback).trim();
  if (kind !== 'hq' && kind !== 'store') {
    throw new AppError(
      { field: 'accountKind', message: 'accountKind 只能是 hq 或 store' },
      ErrorCode.BAD_REQUEST
    );
  }
  return kind;
}

async function assertStoreAccountSlot(storeId, excludeId) {
  const store = getStoreById(storeId);
  if (!store) {
    throw new AppError(
      { field: 'storeId', message: '找不到分店' },
      ErrorCode.BAD_REQUEST
    );
  }
  const filter = {
    accountKind: 'store',
    storeId: store.storeId,
    isDeleted: { $ne: true },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const exists = await Manager.findOne(filter).select('_id');
  if (exists) {
    throw new AppError(
      { field: 'storeId', message: '這間門市已有 POS 帳號' },
      ErrorCode.CONFLICT
    );
  }
  return store;
}

async function assertUniqueCode(code, excludeId) {
  const normalized = String(code || '').trim();
  if (!normalized) return '';
  const filter = { code: normalized, isDeleted: { $ne: true } };
  if (excludeId) filter._id = { $ne: excludeId };
  const exists = await Manager.findOne(filter).select('_id');
  if (exists) {
    throw new AppError(
      { field: 'code', message: '員工編號已存在' },
      ErrorCode.CONFLICT
    );
  }
  return normalized;
}

export async function listManagers() {
  const managers = await Manager.find({ isDeleted: { $ne: true } })
    .populate('permissionTemplate')
    .sort({ createdAt: 1 });
  return {
    managers: managers.map((doc) => doc.toSafeJSON()),
  };
}

export async function createManager(body = {}) {
  const username = String(body.username || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const suppliedPassword = String(body.password || '');
  const generatedPassword = !suppliedPassword;
  const password = generatedPassword ? randomPassword() : suppliedPassword;
  let templateId = await normalizePermissionTemplateId(
    body.permissionTemplateId ?? body.permissionTemplate
  );

  if (!username) {
    throw new AppError(
      { field: 'username', message: '帳號為必填' },
      ErrorCode.BAD_REQUEST
    );
  }
  if (!generatedPassword && password.length < 6) {
    throw new AppError(
      { field: 'password', message: '密碼至少 6 碼' },
      ErrorCode.BAD_REQUEST
    );
  }
  const accountKind = parseAccountKind(body.accountKind, 'hq');
  let storeId = null;
  if (accountKind === 'store') {
    storeId = (await assertStoreAccountSlot(body.storeId)).storeId;
  }

  if (accountKind === 'store') {
    templateId = null;
  } else if (!templateId) {
    const templates = await ensureDefaultTemplates();
    templateId = templates.get(TYPE_TO_TEMPLATE_NAME.staff)?._id || null;
  }
  if (accountKind !== 'store' && !templateId) {
    throw new AppError(
      { field: 'permissionTemplateId', message: '請選擇權限範本' },
      ErrorCode.BAD_REQUEST
    );
  }

  const exists = await Manager.findOne({ username });
  if (exists) {
    throw new AppError(
      { field: 'username', message: '帳號已存在' },
      ErrorCode.CONFLICT
    );
  }

  const template = await findPermissionTemplateById(templateId);
  const code = accountKind === 'store' ? '' : await assertUniqueCode(body.code);
  const type = MANAGER_TYPES.includes(body.type)
    ? body.type
    : inferTypeFromTemplate(template);

  const manager = new Manager({
    username,
    name,
    type,
    accountKind,
    storeId,
    code,
    permissionTemplate: templateId,
  });
  manager.setPassword(password);
  await manager.save();
  await manager.populate('permissionTemplate');

  const result = { manager: manager.toSafeJSON() };
  if (generatedPassword) result.password = password;
  return result;
}

export async function updateManager(id, body = {}) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到管理者' },
      ErrorCode.NOT_FOUND
    );
  }

  const manager = await Manager.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!manager) {
    throw new AppError(
      { field: 'id', message: '找不到管理者' },
      ErrorCode.NOT_FOUND
    );
  }

  if (body.name !== undefined) manager.name = String(body.name || '').trim();
  if (body.accountKind !== undefined) {
    manager.accountKind = parseAccountKind(body.accountKind);
  }
  if (manager.accountKind === 'store') {
    const nextStoreId = body.storeId !== undefined ? body.storeId : manager.storeId;
    manager.storeId = (await assertStoreAccountSlot(nextStoreId, manager._id)).storeId;
    manager.code = '';
  } else {
    manager.storeId = null;
    if (body.code !== undefined) {
      manager.code = await assertUniqueCode(body.code, manager._id);
    }
  }
  if (body.type !== undefined && MANAGER_TYPES.includes(body.type)) {
    manager.type = body.type;
  }

  if (
    body.permissionTemplateId !== undefined ||
    body.permissionTemplate !== undefined
  ) {
    const templateId = await normalizePermissionTemplateId(
      body.permissionTemplateId ?? body.permissionTemplate
    );
    if (!templateId) {
      throw new AppError(
        { field: 'permissionTemplateId', message: '請選擇權限範本' },
        ErrorCode.BAD_REQUEST
      );
    }
    manager.permissionTemplate = templateId;
    const template = await findPermissionTemplateById(templateId);
    if (body.type === undefined) {
      manager.type = inferTypeFromTemplate(template);
    }
  }

  if (body.password) {
    const password = String(body.password);
    if (password.length < 6) {
      throw new AppError(
        { field: 'password', message: '密碼至少 6 碼' },
        ErrorCode.BAD_REQUEST
      );
    }
    manager.setPassword(password);
  }

  await manager.save();
  await manager.populate('permissionTemplate');
  return { manager: manager.toSafeJSON() };
}

export async function deleteManager(id, actor) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到管理者' },
      ErrorCode.NOT_FOUND
    );
  }
  if (actor && String(actor._id) === String(id)) {
    throw new AppError('不能刪除自己的帳號', ErrorCode.BAD_REQUEST);
  }

  const manager = await Manager.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!manager) {
    throw new AppError(
      { field: 'id', message: '找不到管理者' },
      ErrorCode.NOT_FOUND
    );
  }

  manager.isDeleted = true;
  await manager.save();
  await Token.deleteMany({ manager: manager._id });
  return null;
}
