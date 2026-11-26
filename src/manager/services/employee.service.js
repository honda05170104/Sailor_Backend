import mongoose from 'mongoose';
import Employee from '../../models/Employee.js';
import Manager from '../../models/Manager.js';
import PermissionTemplate from '../../models/PermissionTemplate.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { normalizeMobile } from '../../services/orderImport.js';
import { normalizePermissionTemplateId } from '../../utils/managerPermission.js';

function normalizeCode(code) {
  return String(code ?? '').trim();
}

export async function findOperator(code, { store, required = false } = {}) {
  const normalized = normalizeCode(code);
  if (!normalized) {
    if (!required) return null;
    throw new AppError(
      { field: 'employeeCode', message: '請輸入員工編號' },
      ErrorCode.BAD_REQUEST
    );
  }

  const employee = await Employee.findOne({
    code: normalized,
    isDeleted: { $ne: true },
    isActive: { $ne: false },
  });
  if (!employee) {
    throw new AppError(
      { field: 'employeeCode', message: '找不到員工編號' },
      ErrorCode.NOT_FOUND
    );
  }

  if (store && employee.storeId != null && employee.storeId !== store.storeId) {
    throw new AppError(
      { field: 'employeeCode', message: '此員工編號不屬於本店' },
      ErrorCode.FORBIDDEN
    );
  }

  return employee;
}

export async function identifyEmployee(code, { store } = {}) {
  const employee = await findOperator(code, { store, required: true });
  return { employee: employee.toSafeJSON() };
}

function phoneDigits(value) {
  const digits = normalizeMobile(value);
  if (digits.length < 4) {
    throw new AppError(
      { field: 'phone', message: '請輸入電話，員工編號為電話後四碼' },
      ErrorCode.BAD_REQUEST
    );
  }
  return digits;
}

function codeFromPhone(phone) {
  return phone.slice(-4);
}

async function assignableTemplateId(raw) {
  const templateId = await normalizePermissionTemplateId(raw);
  if (!templateId) return null;
  const template = await PermissionTemplate.findById(templateId).select('isSuperUser name');
  if (
    !template ||
    template.isSuperUser ||
    template.name === '門市' ||
    template.name === '最高權限'
  ) {
    throw new AppError(
      { field: 'permissionTemplateId', message: '這個範本不能指派員工' },
      ErrorCode.BAD_REQUEST
    );
  }
  return template._id;
}

async function assertUniquePhone(phone, excludeId) {
  const filter = { phone, isDeleted: { $ne: true } };
  if (excludeId) filter._id = { $ne: excludeId };
  const exists = await Employee.findOne(filter).select('_id');
  if (exists) {
    throw new AppError(
      { field: 'phone', message: '這個電話已經有員工使用' },
      ErrorCode.CONFLICT
    );
  }
  return phone;
}

async function assertUniqueCode(code, excludeId) {
  const normalized = normalizeCode(code);
  if (!normalized) {
    throw new AppError(
      { field: 'code', message: '員工編號為必填' },
      ErrorCode.BAD_REQUEST
    );
  }
  const filter = { code: normalized, isDeleted: { $ne: true } };
  if (excludeId) filter._id = { $ne: excludeId };
  const exists = await Employee.findOne(filter).select('_id');
  if (exists) {
    throw new AppError(
      { field: 'code', message: '這個電話後四碼已經有人使用' },
      ErrorCode.CONFLICT
    );
  }
  return normalized;
}

export async function listEmployees() {
  const employees = await Employee.find({ isDeleted: { $ne: true } }).sort({
    code: 1,
    name: 1,
  });
  return { employees: employees.map((doc) => doc.toSafeJSON()) };
}

export async function createEmployee(body = {}) {
  const name = String(body.name || '').trim();
  if (!name) {
    throw new AppError(
      { field: 'name', message: '請輸入姓名' },
      ErrorCode.BAD_REQUEST
    );
  }
  const phone = await assertUniquePhone(phoneDigits(body.phone));
  const code = await assertUniqueCode(codeFromPhone(phone));
  const employee = await Employee.create({
    code,
    name,
    phone,
    storeId: null,
    isActive: body.isActive !== false,
  });
  return { employee: employee.toSafeJSON() };
}

export async function updateEmployee(id, body = {}) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到員工' },
      ErrorCode.NOT_FOUND
    );
  }
  const employee = await Employee.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!employee) {
    throw new AppError(
      { field: 'id', message: '找不到員工' },
      ErrorCode.NOT_FOUND
    );
  }

  if (body.name !== undefined) employee.name = String(body.name || '').trim();
  if (body.phone !== undefined) {
    const phone = await assertUniquePhone(phoneDigits(body.phone), employee._id);
    employee.phone = phone;
    employee.code = await assertUniqueCode(codeFromPhone(phone), employee._id);
  }
  if (body.isActive !== undefined) employee.isActive = body.isActive === true;
  if (body.permissionTemplateId !== undefined) {
    employee.permissionTemplate = await assignableTemplateId(body.permissionTemplateId);
  }

  await employee.save();
  return { employee: employee.toSafeJSON() };
}

export async function deleteEmployee(id) {
  if (!id || !mongoose.isValidObjectId(id)) {
    throw new AppError(
      { field: 'id', message: '找不到員工' },
      ErrorCode.NOT_FOUND
    );
  }
  const employee = await Employee.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!employee) {
    throw new AppError(
      { field: 'id', message: '找不到員工' },
      ErrorCode.NOT_FOUND
    );
  }
  employee.isDeleted = true;
  await employee.save();
  return null;
}

/** Copy legacy manager staff codes into employees. Store POS accounts are not people. */
export async function backfillEmployeesFromManagers() {
  const managers = await Manager.find({ isDeleted: { $ne: true } });
  for (const manager of managers) {
    if (manager.accountKind === 'store' || manager.type === 'superuser') continue;
    const code = normalizeCode(manager.code);
    if (!code) continue;
    const exists = await Employee.findOne({ code, isDeleted: { $ne: true } });
    if (exists) continue;
    await Employee.create({
      code,
      name: manager.name || manager.username || '',
      storeId: null,
    });
    console.log(`Employee backfilled from manager ${manager.username}: ${code}`);
  }
}
