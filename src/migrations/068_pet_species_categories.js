import {
  LEGACY_SPECIES_TO_CATEGORY,
  PET_SPECIES_SET,
} from '../data/petSpecies.js';

/** Collapse detailed pet species into top-level categories. */
export default {
  name: '068_pet_species_categories',
  async up(db) {
    const pets = db.collection('pets');
    const docs = await pets.find({}).project({ species: 1 }).toArray();

    for (const doc of docs) {
      const raw = String(doc.species || '').trim();
      if (!raw) continue;
      if (PET_SPECIES_SET.has(raw)) continue;

      const species = LEGACY_SPECIES_TO_CATEGORY[raw] || '其他';
      await pets.updateOne({ _id: doc._id }, { $set: { species } });
    }
  },
};
