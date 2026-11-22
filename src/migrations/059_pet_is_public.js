export default {
  name: '059_pet_is_public',
  async up(db) {
    await db.collection('pets').updateMany(
      { isPublic: { $exists: false } },
      { $set: { isPublic: false } }
    );
    await db.collection('pets').createIndex({ isPublic: 1, createdAt: -1 });
  },
};
