import { removeBuiltinPermissionTemplates } from '../manager/services/manager.service.js';

export default {
  name: '062_drop_builtin_permission_templates',
  async up() {
    await removeBuiltinPermissionTemplates();
  },
};
