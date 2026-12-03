import mongoose from 'mongoose';
import Pet from '../../models/Pet.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { uploadPetImageBuffer } from '../../utils/s3.js';
import { normalizePetSpecies } from '../../data/petSpecies.js';
import { issueFirstPetGift } from '../../manager/services/promotion.service.js';

const NAME_MAX = 40;
const SPECIES_NOTE_MAX = 40;
export const PET_PHOTO_MAX = 9;

function requireText(value, field, label, max) {
  const text = String(value ?? '').trim();
  if (!text) {
    return { error: { field, message: `請填${label}` }, value: '' };
  }
  if (text.length > max) {
    return { error: { field, message: `${label}最多 ${max} 個字` }, value: text };
  }
  return { error: null, value: text };
}

function parseBirthday(value) {
  const birthday = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
    return { error: { field: 'birthday', message: '生日格式須為 YYYY-MM-DD' }, value: '' };
  }
  const [year, month, day] = birthday.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { error: { field: 'birthday', message: '生日格式須為 YYYY-MM-DD' }, value: '' };
  }
  return { error: null, value: birthday };
}

function parseSpecies(value) {
  const species = normalizePetSpecies(value);
  if (!species) {
    return { error: { field: 'species', message: '請選擇物種' }, value: '' };
  }
  return { error: null, value: species };
}

function parseSpeciesNote(species, value) {
  const note = String(value ?? '').trim();
  if (species !== '其他') {
    return { error: null, value: '' };
  }
  if (!note) {
    return { error: { field: 'speciesNote', message: '請填寫其他物種' }, value: '' };
  }
  if (note.length > SPECIES_NOTE_MAX) {
    return {
      error: { field: 'speciesNote', message: `其他物種最多 ${SPECIES_NOTE_MAX} 個字` },
      value: note,
    };
  }
  return { error: null, value: note };
}

function parsePetFields(payload = {}) {
  const name = requireText(payload.name, 'name', '名字', NAME_MAX);
  const species = parseSpecies(payload.species);
  const speciesNote = parseSpeciesNote(species.value, payload.speciesNote);
  const birthday = parseBirthday(payload.birthday);
  const errors = [name, species, speciesNote, birthday]
    .map((item) => item.error)
    .filter(Boolean);
  return {
    errors,
    name: name.value,
    species: species.value,
    speciesNote: speciesNote.value,
    birthday: birthday.value,
  };
}

function existingPhotoUrls(pet) {
  const fromList = Array.isArray(pet?.photoUrls)
    ? pet.photoUrls.map((url) => String(url || '').trim()).filter(Boolean)
    : [];
  if (fromList.length) return fromList;
  const single = String(pet?.photoUrl || '').trim();
  return single ? [single] : [];
}

/** Accept JSON array, repeated form fields, or comma-separated string. */
function parsePhotoUrlList(value) {
  if (value == null || value === '') return null;
  if (Array.isArray(value)) {
    return value.map((url) => String(url || '').trim()).filter(Boolean);
  }
  const raw = String(value).trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((url) => String(url || '').trim()).filter(Boolean);
      }
    } catch {
      // fall through
    }
  }
  return raw
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);
}

async function uploadPhotos(files = []) {
  const urls = [];
  for (const file of files) {
    if (!file?.buffer?.length) continue;
    const uploaded = await uploadPetImageBuffer(file.buffer, file.mimetype);
    urls.push(uploaded.url);
  }
  return urls;
}

function withCover(photoUrls) {
  const urls = photoUrls.map((url) => String(url || '').trim()).filter(Boolean);
  return {
    photoUrls: urls,
    photoUrl: urls[0] || '',
  };
}

async function findOwnedPet(user, id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('找不到寵物', ErrorCode.NOT_FOUND);
  }
  const pet = await Pet.findOne({ _id: id, user: user._id });
  if (!pet) {
    throw new AppError('找不到寵物', ErrorCode.NOT_FOUND);
  }
  return pet;
}

export async function listUserPets(userId) {
  const pets = await Pet.find({ user: userId }).sort({ createdAt: 1, _id: 1 });
  return pets.map((pet) => pet.toSafeJSON());
}

export async function listPets(user) {
  return { pets: await listUserPets(user._id) };
}

export async function createPet(user, payload = {}, files = []) {
  const fields = parsePetFields(payload);
  const list = Array.isArray(files) ? files.filter((file) => file?.buffer?.length) : [];
  if (!list.length) {
    fields.errors.push({ field: 'photos', message: '請上傳照片' });
  } else if (list.length > PET_PHOTO_MAX) {
    fields.errors.push({
      field: 'photos',
      message: `照片最多 ${PET_PHOTO_MAX} 張`,
    });
  }
  if (fields.errors.length) {
    throw new AppError(fields.errors, ErrorCode.BAD_REQUEST);
  }

  const photoUrls = await uploadPhotos(list);
  const pet = await Pet.create({
    user: user._id,
    name: fields.name,
    species: fields.species,
    speciesNote: fields.speciesNote,
    birthday: fields.birthday,
    ...withCover(photoUrls),
    isPublic: false,
  });

  const petCount = await Pet.countDocuments({ user: user._id });
  if (petCount === 1) {
    try {
      await issueFirstPetGift(user);
    } catch (error) {
      console.error(
        `First pet gift failed for user ${user._id}:`,
        error?.message || error
      );
    }
  }

  return { pet: pet.toSafeJSON() };
}

export async function updatePet(user, id, payload = {}, files = []) {
  const pet = await findOwnedPet(user, id);
  const fields = parsePetFields(payload);
  const uploaded = Array.isArray(files)
    ? files.filter((file) => file?.buffer?.length)
    : [];

  const keepFromPayload =
    payload.photoUrls !== undefined
      ? parsePhotoUrlList(payload.photoUrls)
      : payload.photoUrl !== undefined
        ? parsePhotoUrlList(
            Array.isArray(payload.photoUrl) ? payload.photoUrl : [payload.photoUrl]
          )
        : null;

  const current = existingPhotoUrls(pet);
  const kept = keepFromPayload == null ? current : keepFromPayload;
  const allowed = new Set(current);
  const keptValid = kept.filter((url) => allowed.has(url));

  if (uploaded.length > PET_PHOTO_MAX) {
    fields.errors.push({
      field: 'photos',
      message: `照片最多 ${PET_PHOTO_MAX} 張`,
    });
  }

  if (fields.errors.length) {
    throw new AppError(fields.errors, ErrorCode.BAD_REQUEST);
  }

  const newUrls = await uploadPhotos(uploaded);
  const nextUrls = [...keptValid, ...newUrls];
  if (!nextUrls.length) {
    throw new AppError(
      { field: 'photos', message: '請至少保留一張照片' },
      ErrorCode.BAD_REQUEST
    );
  }
  if (nextUrls.length > PET_PHOTO_MAX) {
    throw new AppError(
      { field: 'photos', message: `照片最多 ${PET_PHOTO_MAX} 張` },
      ErrorCode.BAD_REQUEST
    );
  }

  pet.name = fields.name;
  pet.species = fields.species;
  pet.speciesNote = fields.speciesNote;
  // Birthday is immutable after create.
  const cover = withCover(nextUrls);
  pet.photoUrls = cover.photoUrls;
  pet.photoUrl = cover.photoUrl;
  await pet.save();
  return { pet: pet.toSafeJSON() };
}

export async function removePet(user, id) {
  const pet = await findOwnedPet(user, id);
  await pet.deleteOne();
  return { id: pet._id };
}
