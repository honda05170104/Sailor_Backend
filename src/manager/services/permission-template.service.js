import mongoose from 'mongoose';
import PermissionTemplate from '../../models/PermissionTemplate.js';
import Manager from '../../models/Manager.js';
import Employee from '../../models/Employee.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import {
  AUTH_SCOPE_KEYS,
  AUTH_SCOPE_LABELS,
  normalizeAuthScope,
} from '../../constants/permissions.js';
import { sanitizePermissionTemplateForApi } from '../../utils/managerPermission.js';

export async function listPermissionTemplates() {
  const templates = await PermissionTemplate.find({
    isSuperUser: { $ne: true },
    name: { $nin: ['門市', '最高權限'] },
  }).sort({ name: 1 });
  return {
    permissionTemplates: templates.map((doc) =>
      sanitizePermissionTemplateForApi(doc, { includeSuperUserFlag: true })
    ),
    authScopeKeys: AUTH_SCOPE_KEYS.map((key) => ({
      key,
      label: AUTH_SCOPE_LABELS[key] || key,
    })),
  };
}

export async function getPermissionTemplate(id) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }
  const template = await PermissionTemplate.findById(id);
  if (!template) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }
  return {
    permissionTemplate: sanitizePermissionTemplateForApi(template, {
      includeSuperUserFlag: true,
    }),
  };
}

function parseBody(body = {}) {
  const name = String(body.name || '').trim();
  if (!name) {
    throw new AppError(
      { field: 'name', message: '名稱為必填' },
      ErrorCode.BAD_REQUEST
    );
  }
  const description = String(body.description || '').trim();
  const authScope = normalizeAuthScope(body.authScope || {});
  return { name, description, authScope };
}

export async function createPermissionTemplate(body = {}) {
  const data = parseBody(body);
  const exists = await PermissionTemplate.findOne({ name: data.name });
  if (exists) {
    throw new AppError(
      { field: 'name', message: '權限範本名稱已存在' },
      ErrorCode.CONFLICT
    );
  }

  const template = await PermissionTemplate.create({
    ...data,
    isSuperUser: false,
  });

  return {
    permissionTemplate: sanitizePermissionTemplateForApi(template, {
      includeSuperUserFlag: true,
    }),
  };
}

export async function updatePermissionTemplate(id, body = {}) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }

  const template = await PermissionTemplate.findById(id);
  if (!template) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }

  if (template.isSuperUser) {
    throw new AppError('最高權限範本不可修改', ErrorCode.FORBIDDEN);
  }

  const data = parseBody({ ...template.toObject(), ...body, name: body.name ?? template.name });
  const clash = await PermissionTemplate.findOne({
    name: data.name,
    _id: { $ne: template._id },
  });
  if (clash) {
    throw new AppError(
      { field: 'name', message: '權限範本名稱已存在' },
      ErrorCode.CONFLICT
    );
  }

  template.name = data.name;
  template.description = data.description;
  template.authScope = data.authScope;
  await template.save();

  return {
    permissionTemplate: sanitizePermissionTemplateForApi(template, {
      includeSuperUserFlag: true,
    }),
  };
}

export async function deletePermissionTemplate(id) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }

  const template = await PermissionTemplate.findById(id);
  if (!template) {
    throw new AppError(
      { field: 'id', message: '找不到權限範本' },
      ErrorCode.NOT_FOUND
    );
  }

  if (template.isSuperUser) {
    throw new AppError('最高權限範本不可刪除', ErrorCode.FORBIDDEN);
  }

  const inUse = await Manager.countDocuments({
    permissionTemplate: template._id,
    isDeleted: { $ne: true },
  });
  if (inUse > 0) {
    throw new AppError('仍有管理者使用此範本，無法刪除', ErrorCode.CONFLICT);
  }

  await Employee.updateMany(
    { permissionTemplate: template._id },
    { $set: { permissionTemplate: null } }
  );
  await template.deleteOne();
  return null;
}
