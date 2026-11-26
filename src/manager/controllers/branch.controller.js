import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import * as branchService from '../services/branch.service.js';

export const list = asyncHandler(async (req, res) => {
  const data = await branchService.listBranches();
  if (req.store) {
    data.branches = data.branches.filter((branch) => branch.storeId === req.store.storeId);
  }
  return success(res, data);
});
