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

export const overview = asyncHandler(async (_req, res) => {
  const data = await productService.getProductsOverview();
  return success(res, data);
});

export const categories = asyncHandler(async (_req, res) => {
  const data = await productService.listCategories();
  return success(res, data);
});

export const categoryTree = asyncHandler(async (_req, res) => {
  const data = await productService.getCategoryTree();
  return success(res, data);
});

export const replaceCategoryTree = asyncHandler(async (req, res) => {
  const data = await productService.replaceCategoryTree(req.body?.tree);
  return success(res, data);
});

export const createCategory = asyncHandler(async (req, res) => {
  const data = await productService.createCategoryNode({
    parentId: req.body?.parentId || null,
    label: req.body?.label,
    asLeaf: req.body?.asLeaf !== false,
  });
  return success(res, data);
});

export const updateCategory = asyncHandler(async (req, res) => {
  const data = await productService.updateCategoryNode(req.params.id, {
    label: req.body?.label,
  });
  return success(res, data);
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const data = await productService.deleteCategoryNode(req.params.id);
  return success(res, data);
});

export const get = asyncHandler(async (req, res) => {
  const data = await productService.getProduct(req.params.id);
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const data = await productService.createProduct(req.body);
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await productService.updateProduct(req.params.id, req.body);
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  await productService.deleteProduct(req.params.id);
  return success(res, null);
});
