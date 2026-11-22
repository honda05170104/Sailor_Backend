import multer from 'multer';
import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import * as petService from '../services/pet.service.js';

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const mime = String(file.mimetype || '').toLowerCase();
    if (IMAGE_TYPES.has(mime)) {
      cb(null, true);
      return;
    }
    cb(
      new AppError(
        { field: 'photo', message: '只支援 jpg、png、webp、gif' },
        ErrorCode.BAD_REQUEST
      )
    );
  },
});

export function uploadPetPhoto(req, res, next) {
  upload.single('photo')(req, res, (error) => {
    if (!error) return next();
    if (error.isOperational) return next(error);
    if (error.code === 'LIMIT_FILE_SIZE') {
      return next(
        new AppError(
          { field: 'photo', message: '照片不能超過 5MB' },
          ErrorCode.BAD_REQUEST
        )
      );
    }
    return next(error);
  });
}

function petId(req) {
  return req.params.id || req.body?.id;
}

export const list = asyncHandler(async (req, res) => {
  const data = await petService.listPets(req.user);
  return success(res, data);
});

export const create = asyncHandler(async (req, res) => {
  const data = await petService.createPet(req.user, req.body || {}, req.file);
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await petService.updatePet(req.user, petId(req), req.body || {}, req.file);
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await petService.removePet(req.user, petId(req));
  return success(res, data);
});
