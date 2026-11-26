import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import { assertSameStore, requireOperator } from '../../utils/operatingContext.js';
import * as importedOrderService from '../services/imported-order.service.js';

export const list = asyncHandler(async (req, res) => {
  const query = { ...(req.query || {}) };
  if (req.store) {
    if (query.branchId) assertSameStore(req.store, query.branchId);
    query.branchId = req.store.id;
  }
  const data = await importedOrderService.listOrderImports(query);
  return success(res, data);
});

export const get = asyncHandler(async (req, res) => {
  const data = await importedOrderService.getOrderImport(req.params.id);
  assertSameStore(req.store, data.orderImport?.branch);
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  await requireOperator(req);
  const existing = await importedOrderService.getOrderImport(req.params.id);
  assertSameStore(req.store, existing.orderImport?.branch);
  const data = await importedOrderService.removeOrderImport(req.params.id);
  return success(res, data);
});
