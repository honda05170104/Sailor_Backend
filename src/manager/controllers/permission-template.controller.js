import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as permissionTemplateService from '../services/permission-template.service.js';

export const list = asyncHandler(async (_req, res) => {
  const data = await permissionTemplateService.listPermissionTemplates();
  return success(res, data);
});

export const get = asyncHandler(async (req, res) => {
  const data = await permissionTemplateService.getPermissionTemplate(req.params.id);
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const data = await permissionTemplateService.createPermissionTemplate(req.body || {});
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await permissionTemplateService.updatePermissionTemplate(
    req.params.id,
    req.body || {}
  );
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await permissionTemplateService.deletePermissionTemplate(req.params.id);
  return success(res, data);
});
