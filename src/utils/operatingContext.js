import AppError from './AppError.js';
import { ErrorCode } from '../constants/codes.js';
import { getStoreById } from '../data/stores.js';
import { findOperator } from '../manager/services/employee.service.js';

export function assertSameStore(sessionStore, branchRef) {
  if (!sessionStore) return;
  const branch = getStoreById(branchRef);
  if (!branch || branch.storeId !== sessionStore.storeId) {
    throw new AppError('只能操作本店資料', ErrorCode.FORBIDDEN);
  }
}

/** Store POS is locked to its own store. HQ keeps the caller's branch id. */
export function resolveBranchId(req, requested) {
  if (!req.store) return requested;
  if (requested != null && String(requested).trim() !== '') {
    assertSameStore(req.store, requested);
  }
  return req.store.id;
}

export async function requireOperator(req) {
  const storeAccount = req.manager?.accountKind === 'store';
  const code = req.body?.employeeCode ?? req.headers?.['x-employee-code'];
  const employee = await findOperator(code, {
    store: storeAccount ? req.store : null,
    required: storeAccount,
  });
  req.employee = employee;
  return employee;
}
