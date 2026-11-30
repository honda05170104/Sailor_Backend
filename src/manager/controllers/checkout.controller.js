import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { requireOperator } from '../../utils/operatingContext.js';
import * as checkoutService from '../services/checkout.service.js';

function requireStoreSession(req) {
  if (!req.store) {
    throw new AppError(
      { field: 'store', message: '結帳請用門市 POS 帳號' },
      ErrorCode.FORBIDDEN
    );
  }
  return req.store;
}

export const today = asyncHandler(async (req, res) => {
  const store = requireStoreSession(req);
  const data = await checkoutService.listTodayTransactions({ store });
  return success(res, data);
});

export const categories = asyncHandler(async (req, res) => {
  requireStoreSession(req);
  const data = await checkoutService.listCheckoutCategories();
  return success(res, data);
});

export const search = asyncHandler(async (req, res) => {
  const store = requireStoreSession(req);
  const data = await checkoutService.searchCheckoutVariants({
    q: req.query.q,
    category: req.query.category,
    store,
  });
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const store = requireStoreSession(req);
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
