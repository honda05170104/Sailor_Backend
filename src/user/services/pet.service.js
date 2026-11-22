import mongoose from 'mongoose';
import Pet from '../../models/Pet.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { uploadImageBuffer } from '../../utils/s3.js';
import { PET_SPECIES } from '../../data/petSpecies.js';

const NAME_MAX = 40;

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

function parsePublic(value) {
  return value === true || value === 'true' || value === '1' || value === 'on';
}

function parseSpecies(value) {
  const species = String(value ?? '').trim();
  if (!PET_SPECIES.has(species)) {
    return { error: { field: 'species', message: '請選擇物種' }, value: '' };
  }
  return { error: null, value: species };
}

function parsePetFields(payload = {}) {
  const name = requireText(payload.name, 'name', '名字', NAME_MAX);
  const species = parseSpecies(payload.species);
  const birthday = parseBirthday(payload.birthday);
  const errors = [name, species, birthday].map((item) => item.error).filter(Boolean);
  return {
    errors,
    name: name.value,
    species: species.value,
    birthday: birthday.value,
    isPublic: parsePublic(payload.isPublic),
  };
}

async function uploadPhoto(file) {
  const uploaded = await uploadImageBuffer(file.buffer, {
    contentType: file.mimetype,
    folder: 'pets',
  });
  return uploaded.url;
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

export async function createPet(user, payload = {}, file) {
  const fields = parsePetFields(payload);
  if (!file?.buffer?.length) {
    fields.errors.push({ field: 'photo', message: '請上傳照片' });
  }
  if (fields.errors.length) {
    throw new AppError(fields.errors, ErrorCode.BAD_REQUEST);
  }

  const pet = await Pet.create({
    user: user._id,
    name: fields.name,
    species: fields.species,
    birthday: fields.birthday,
    photoUrl: await uploadPhoto(file),
    isPublic: fields.isPublic,
  });
  return { pet: pet.toSafeJSON() };
}

export async function updatePet(user, id, payload = {}, file) {
  const pet = await findOwnedPet(user, id);
  const fields = parsePetFields(payload);
  if (fields.errors.length) {
    throw new AppError(fields.errors, ErrorCode.BAD_REQUEST);
  }

  pet.name = fields.name;
  pet.species = fields.species;
  pet.birthday = fields.birthday;
  pet.isPublic = fields.isPublic;
  if (file?.buffer?.length) {
    pet.photoUrl = await uploadPhoto(file);
  }
  await pet.save();
  return { pet: pet.toSafeJSON() };
}

export async function removePet(user, id) {
  const pet = await findOwnedPet(user, id);
  await pet.deleteOne();
  return { id: pet._id };
}
