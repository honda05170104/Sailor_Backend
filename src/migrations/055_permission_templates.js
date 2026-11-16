import PermissionTemplate from '../models/PermissionTemplate.js';
import Manager from '../models/Manager.js';
import {
  DEFAULT_PERMISSION_TEMPLATES,
  TYPE_TO_TEMPLATE_NAME,
  normalizeAuthScope,
} from '../constants/permissions.js';

export default {
  name: '055_permission_templates',
  async up() {
    const byName = new Map();

    for (const seed of DEFAULT_PERMISSION_TEMPLATES) {
      let doc = await PermissionTemplate.findOne({ name: seed.name });
      if (!doc) {
        doc = await PermissionTemplate.create({
          name: seed.name,
          description: seed.description,
          bgColor: seed.bgColor,
          isSuperUser: seed.isSuperUser,
          authScope: normalizeAuthScope(seed.authScope),
        });
        console.log(`  created template: ${seed.name}`);
      } else {
        doc.description = seed.description;
        doc.bgColor = seed.bgColor;
        doc.isSuperUser = seed.isSuperUser;
        doc.authScope = normalizeAuthScope(seed.authScope);
        await doc.save();
        console.log(`  updated template: ${seed.name}`);
      }
      byName.set(seed.name, doc);
    }

    const managers = await Manager.find({});
    for (const manager of managers) {
      if (manager.permissionTemplate) continue;
      const templateName =
        TYPE_TO_TEMPLATE_NAME[manager.type] || TYPE_TO_TEMPLATE_NAME.staff;
      const template = byName.get(templateName);
      if (!template) continue;
      manager.permissionTemplate = template._id;
      await manager.save();
      console.log(`  linked manager ${manager.username} → ${templateName}`);
    }
  },
};
