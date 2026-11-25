async function dropCollection(db, name) {
  await db.collection(name).drop().catch((error) => {
    if (error?.codeName !== 'NamespaceNotFound' && error?.code !== 26) throw error;
  });
}

export default {
  name: '057_drop_species',
  async up(db) {
    await dropCollection(db, 'species');
    await dropCollection(db, 'speciesreviews');
    await db.collection('users').updateMany(
      {
        $or: [
          { interestedSpecies: { $exists: true } },
          { speciesFormFilled: { $exists: true } },
          { otherSpecies: { $exists: true } },
        ],
      },
      { $unset: { interestedSpecies: '', speciesFormFilled: '', otherSpecies: '' } }
    );
  },
};
