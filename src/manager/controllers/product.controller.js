import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as productService from '../services/product.service.js';

export const list = asyncHandler(async (req, res) => {
  const data = await productService.listProducts({
    q: req.query.q,
    category: req.query.category,
    page: req.query.page,
  });
  return success(res, data);
});

export const categories = asyncHandler(async (_req, res) => {
  const data = await productService.listCategories();
  return success(res, data);
});

export const get = asyncHandler(async (req, res) => {
  const data = await productService.getProduct(req.params.id);
  return success(res, data);
});
