/** Move legacy single photoUrl into photoUrls array. */
export default {
  name: '067_pet_photo_urls',
  async up(db) {
    const pets = db.collection('pets');
    const docs = await pets
      .find({})
      .project({ photoUrl: 1, photoUrls: 1 })
      .toArray();

    for (const doc of docs) {
      const fromList = Array.isArray(doc.photoUrls)
        ? doc.photoUrls.map((url) => String(url || '').trim()).filter(Boolean)
        : [];
      const single = String(doc.photoUrl || '').trim();
      const photoUrls = fromList.length ? fromList : single ? [single] : [];
      if (!photoUrls.length) continue;

      await pets.updateOne(
        { _id: doc._id },
        {
          $set: {
            photoUrls,
            photoUrl: photoUrls[0],
          },
        }
      );
    }
  },
};
