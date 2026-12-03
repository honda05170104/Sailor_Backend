import { normalizePetSpecies } from '../data/petSpecies.js';

export default {
  name: '060_pet_species',
  async up(db) {
    const pets = db.collection('pets');
    const docs = await pets
      .find({
        $or: [{ species: { $exists: false } }, { species: '' }],
      })
      .toArray();

    for (const doc of docs) {
      const kind = String(doc.kind || '').trim();
      const animal = String(doc.animal || '').trim();
      const species =
        normalizePetSpecies(kind) || normalizePetSpecies(animal) || '其他';
      await pets.updateOne(
        { _id: doc._id },
        { $set: { species }, $unset: { animal: '', kind: '' } }
      );
    }
  },
};
