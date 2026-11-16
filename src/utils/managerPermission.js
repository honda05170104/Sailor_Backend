import mongoose from 'mongoose';
import PermissionTemplate from '../models/PermissionTemplate.js';
import {
  AUTH_SCOPE_KEYS,
  emptyAuthScope,
  normalizeAuthScope,
} from '../constants/permissions.js';
import AppError from './AppError.js';
import { ErrorCode } from '../constants/codes.js';

export function isSuperUserTemplate(template) {
  return template?.isSuperUser === true;
}

export function sanitizePermissionTemplateForApi(template, { includeSuperUserFlag = false } = {}) {
  if (template == null) return null;
  if (typeof template.toSafeJSON === 'function') {
    return template.toSafeJSON({ includeSuperUserFlag });
  }
  const obj = { ...template };
  const json = {
    id: obj._id || obj.id,
    name: obj.name,
    description: obj.description || '',
    bgColor: obj.bgColor || '#000000',
    authScope: normalizeAuthScope(obj.authScope || {}),
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
  if (includeSuperUserFlag) json.isSuperUser = obj.isSuperUser === true;
  return json;
}

export function hasAssignedPermissionTemplate(manager) {
  const id = manager?.permissionTemplate;
  return id != null && id !== '';
}

export async function findPermissionTemplateById(templateId) {
  if (!templateId) return null;
  return PermissionTemplate.findById(templateId);
}

export function resolveAuthScope(template) {
  if (!template) return emptyAuthScope(false);
  if (isSuperUserTemplate(template)) return emptyAuthScope(true);
  return normalizeAuthScope(template.authScope || {});
}

export function managerHasPermission(manager, template, permissionField) {
  if (!permissionField) return true;
  if (!AUTH_SCOPE_KEYS.includes(permissionField)) return false;
  if (isSuperUserTemplate(template)) return true;
  const scope = resolveAuthScope(template);
  return scope[permissionField] === true;
}

export async function normalizePermissionTemplateId(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '' || raw === 'null') return null;

  const idStr = String(raw).trim();
  if (!mongoose.isValidObjectId(idStr)) {
    throw new AppError(
      { field: 'permissionTemplateId', message: 'permissionTemplateId 格式不正確' },
      ErrorCode.BAD_REQUEST
    );
  }

  const template = await PermissionTemplate.findById(idStr).select('_id').lean();
  if (!template) {
    throw new AppError(
      { field: 'permissionTemplateId', message: '找不到指定的權限範本' },
      ErrorCode.BAD_REQUEST
    );
  }

  return template._id;
}

export function buildMePayload(manager, template) {
  const isSuperUser = isSuperUserTemplate(template);
  return {
    manager: manager.toSafeJSON(),
    permissionTemplate: sanitizePermissionTemplateForApi(template, {
      includeSuperUserFlag: true,
    }),
    authScope: resolveAuthScope(template),
    isSuperUser,
  };
}
