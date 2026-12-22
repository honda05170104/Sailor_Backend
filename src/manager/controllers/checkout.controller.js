import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { getStoreById } from '../../data/stores.js';
import { requireOperator } from '../../utils/operatingContext.js';
import * as checkoutService from '../services/checkout.service.js';

function resolveStoreSession(req, requestedStoreId) {
  if (req.store) return req.store;

  const raw =
    requestedStoreId ??
    req.body?.storeId ??
    req.query?.storeId ??
    req.body?.store ??
    req.query?.store;
  const store = getStoreById(raw);
  if (!store) {
    throw new AppError(
      { field: 'storeId', message: '請先選擇門市' },
      ErrorCode.BAD_REQUEST
    );
  }
  return store;
}

export const today = asyncHandler(async (req, res) => {
  const store = resolveStoreSession(req, req.query.storeId);
  const data = await checkoutService.listTodayTransactions({
    store,
    from: req.query.from,
    to: req.query.to,
  });
  return success(res, data);
});

export const categories = asyncHandler(async (req, res) => {
  resolveStoreSession(req, req.query.storeId);
  const data = await checkoutService.listCheckoutCategories();
  return success(res, data);
});

export const search = asyncHandler(async (req, res) => {
  const store = resolveStoreSession(req, req.query.storeId);
  const data = await checkoutService.searchCheckoutVariants({
    q: req.query.q,
    category: req.query.category,
    store,
    exact: req.query.exact,
  });
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const store = resolveStoreSession(req, req.body?.storeId);
  const employee = await requireOperator(req);
  const body = req.body || {};
  const data = await checkoutService.createCheckout({
    store,
    userId: body.userId,
    items: body.items,
    paymentMethod: body.paymentMethod,
    invoiceType: body.invoiceType,
    invoice: body.invoice,
    note: body.note,
    userCouponId: body.userCouponId,
    pointsUsed: body.pointsUsed,
    employeeCode: employee?.code || body.employeeCode || '',
  });
  return success(res, data);
});
