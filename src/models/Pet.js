import mongoose from 'mongoose';

const petSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    /** Top-level category, for example 守宮 / 其他. */
    species: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    /** Free text when species is 其他. */
    speciesNote: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    /** YYYY-MM-DD */
    birthday: {
      type: String,
      required: true,
      trim: true,
    },
    /** One or more photo URLs; first is the cover. */
    photoUrls: {
      type: [String],
      default: [],
    },
    /** Legacy single photo; kept in sync with photoUrls[0]. */
    photoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    /** Other members can see this pet when true. */
    isPublic: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true, versionKey: false }
);

petSchema.index({ user: 1, createdAt: 1 });
petSchema.index({ isPublic: 1, createdAt: -1 });

function normalizePhotoUrls(doc) {
  const fromList = Array.isArray(doc.photoUrls)
    ? doc.photoUrls.map((url) => String(url || '').trim()).filter(Boolean)
    : [];
  if (fromList.length) return fromList;
  const single = String(doc.photoUrl || '').trim();
  return single ? [single] : [];
}

petSchema.methods.toSafeJSON = function toSafeJSON() {
  const photoUrls = normalizePhotoUrls(this);
  return {
    id: this._id,
    name: this.name,
    species: this.species || this.kind || this.animal || '',
    speciesNote: this.speciesNote || '',
    birthday: this.birthday,
    photoUrls,
    photoUrl: photoUrls[0] || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Pet', petSchema);
