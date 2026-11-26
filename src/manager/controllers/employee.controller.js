import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as employeeService from '../services/employee.service.js';

export const identify = asyncHandler(async (req, res) => {
  const code = req.body?.code ?? req.body?.employeeCode ?? req.headers?.['x-employee-code'];
  const store = req.manager?.accountKind === 'store' ? req.store : null;
  const data = await employeeService.identifyEmployee(code, { store });
  return success(res, data);
});

export const list = asyncHandler(async (_req, res) => {
  const data = await employeeService.listEmployees();
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const data = await employeeService.createEmployee(req.body || {});
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await employeeService.updateEmployee(req.params.id, req.body || {});
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await employeeService.deleteEmployee(req.params.id);
  return success(res, data);
});
