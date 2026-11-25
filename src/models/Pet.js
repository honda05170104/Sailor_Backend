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
    /** Selected species, for example 豹紋守宮. */
    species: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    /** YYYY-MM-DD */
    birthday: {
      type: String,
      required: true,
      trim: true,
    },
    photoUrl: {
      type: String,
      required: true,
      trim: true,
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

petSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    name: this.name,
    species: this.species || this.kind || this.animal || '',
    birthday: this.birthday,
    photoUrl: this.photoUrl,
    isPublic: Boolean(this.isPublic),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Pet', petSchema);
