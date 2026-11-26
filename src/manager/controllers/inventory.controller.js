import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as inventoryService from '../services/inventory.service.js';

export const get = asyncHandler(async (req, res) => {
  const data = await inventoryService.getProductStock(req.params.id);
  return success(res, data);
});

export const inbound = asyncHandler(async (req, res) => {
  const data = await inventoryService.receiveStock({
    productId: req.params.id,
    variantExternalId: req.body.variantExternalId,
    storeId: req.body.storeId,
    quantity: req.body.quantity,
    employeeCode: req.body.employeeCode,
    note: req.body.note,
  });
  return success(res, data);
});

export const transfer = asyncHandler(async (req, res) => {
  const data = await inventoryService.transferStock({
    productId: req.params.id,
    variantExternalId: req.body.variantExternalId,
    fromStoreId: req.body.fromStoreId,
    toStoreId: req.body.toStoreId,
    quantity: req.body.quantity,
    employeeCode: req.body.employeeCode,
    note: req.body.note,
  });
  return success(res, data);
});

export const adjust = asyncHandler(async (req, res) => {
  const data = await inventoryService.adjustStock({
    productId: req.params.id,
    variantExternalId: req.body.variantExternalId,
    storeId: req.body.storeId,
    quantity: req.body.quantity,
    employeeCode: req.body.employeeCode,
    note: req.body.note,
  });
  return success(res, data);
});
