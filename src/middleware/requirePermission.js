import AppError from '../utils/AppError.js';
import { ErrorCode } from '../constants/codes.js';
import { managerHasPermission } from '../utils/managerPermission.js';

/**
 * Use after managerAuth() when a second permission check is needed on the same route chain.
 * Prefer managerAuth('canX') for a single check.
 */
export default function requirePermission(permissionField) {
  return (req, _res, next) => {
    if (req.isSuperUser === true) return next();

    if (
      !managerHasPermission(
        req.manager,
        req.permissionTemplate,
        permissionField
      )
    ) {
      return next(new AppError('您沒有此權限', ErrorCode.FORBIDDEN));
    }

    return next();
  };
}

/** Pass if the manager has any of the listed permissions. */
export function requireAnyPermission(...permissionFields) {
  return (req, _res, next) => {
    if (req.isSuperUser === true) return next();

    const ok = permissionFields.some((field) =>
      managerHasPermission(req.manager, req.permissionTemplate, field)
    );
    if (!ok) {
      return next(new AppError('您沒有此權限', ErrorCode.FORBIDDEN));
    }
    return next();
  };
}
