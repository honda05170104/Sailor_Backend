import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as managerService from '../services/manager.service.js';

export const list = asyncHandler(async (_req, res) => {
  const data = await managerService.listManagers();
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const data = await managerService.createManager(req.body || {});
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await managerService.updateManager(req.params.id, req.body || {});
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await managerService.deleteManager(req.params.id, req.manager);
  return success(res, data);
});
