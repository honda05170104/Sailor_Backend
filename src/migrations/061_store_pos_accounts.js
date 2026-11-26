import { ensureStoreAccounts } from '../manager/services/manager.service.js';
import { backfillEmployeesFromManagers } from '../manager/services/employee.service.js';

export default {
  name: '061_store_pos_accounts',
  async up() {
    await ensureStoreAccounts();
    await backfillEmployeesFromManagers();
  },
};
