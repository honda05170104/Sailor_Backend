import Manager from '../models/Manager.js';
import Token from '../models/Token.js';
import AppError from '../utils/AppError.js';
import { ErrorCode } from '../constants/codes.js';
import asyncHandler from './asyncHandler.js';
import {
  findPermissionTemplateById,
  hasAssignedPermissionTemplate,
  isSuperUserTemplate,
  managerHasPermission,
  resolveAuthScope,
} from '../utils/managerPermission.js';

const AUTH_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function getBearerToken(req) {
  const header = req.headers.authorization;
  if (!header) return null;

  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;

  return token;
}

function isTokenExpired(issuedAt) {
  if (!issuedAt) return true;
  return Date.now() - new Date(issuedAt).getTime() > AUTH_TOKEN_TTL_MS;
}

/**
 * Auth + optional single authScope check (Booking checkAdminAuth style).
 * Usage: managerAuth() or managerAuth('canManageMembers')
 */
function managerAuth(permissionField) {
  return asyncHandler(async (req, _res, next) => {
    const token = getBearerToken(req);

    if (!token) {
      throw new AppError('Unauthorized', ErrorCode.UNAUTHORIZED);
    }

    const tokenDoc = await Token.findOne({ token, manager: { $ne: null } });
    if (!tokenDoc) {
      throw new AppError('Unauthorized', ErrorCode.UNAUTHORIZED);
    }

    if (isTokenExpired(tokenDoc.issuedAt)) {
      await tokenDoc.deleteOne();
      throw new AppError('Unauthorized', ErrorCode.UNAUTHORIZED);
    }

    const manager = await Manager.findById(tokenDoc.manager);
    if (!manager || manager.isDeleted) {
      await tokenDoc.deleteOne();
      throw new AppError('Unauthorized', ErrorCode.UNAUTHORIZED);
    }

    if (!hasAssignedPermissionTemplate(manager)) {
      throw new AppError('您沒有權限', ErrorCode.UNAUTHORIZED);
    }

    const template = await findPermissionTemplateById(manager.permissionTemplate);
    if (!template) {
      throw new AppError('您沒有權限', ErrorCode.UNAUTHORIZED);
    }

    req.manager = manager;
    req.token = token;
    req.permissionTemplate = template;
    req.authScope = resolveAuthScope(template);
    req.isSuperUser = isSuperUserTemplate(template);

    if (
      permissionField &&
      !managerHasPermission(manager, template, permissionField)
    ) {
      throw new AppError('您沒有此權限', ErrorCode.FORBIDDEN);
    }

    next();
  });
}

export default managerAuth;
