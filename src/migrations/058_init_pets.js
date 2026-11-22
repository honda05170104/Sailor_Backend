export default {
  name: '058_init_pets',
  async up(db) {
    await db.collection('pets').createIndex({ user: 1, createdAt: 1 });
  },
};
