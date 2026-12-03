import multer from 'multer';
import asyncHandler from '../../middleware/asyncHandler.js';
import { success } from '../../utils/response.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import * as petService from '../services/pet.service.js';

const { PET_PHOTO_MAX } = petService;

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: PET_PHOTO_MAX,
  },
  fileFilter(_req, file, cb) {
    const mime = String(file.mimetype || '').toLowerCase();
    if (IMAGE_TYPES.has(mime)) {
      cb(null, true);
      return;
    }
    cb(
      new AppError(
        { field: 'photos', message: '只支援 jpg、png、webp、gif' },
        ErrorCode.BAD_REQUEST
      )
    );
  },
});

function collectPhotoFiles(req) {
  const files = [];
  const bag = req.files;
  if (Array.isArray(bag)) {
    files.push(...bag);
  } else if (bag && typeof bag === 'object') {
    if (Array.isArray(bag.photos)) files.push(...bag.photos);
    if (Array.isArray(bag.photo)) files.push(...bag.photo);
  }
  if (req.file) files.push(req.file);
  return files.filter((file) => file?.buffer?.length);
}

export function uploadPetPhoto(req, res, next) {
  upload.fields([
    { name: 'photos', maxCount: PET_PHOTO_MAX },
    { name: 'photo', maxCount: PET_PHOTO_MAX },
  ])(req, res, (error) => {
    if (!error) return next();
    if (error.isOperational) return next(error);
    if (error.code === 'LIMIT_FILE_SIZE') {
      return next(
        new AppError(
          { field: 'photos', message: '照片不能超過 5MB' },
          ErrorCode.BAD_REQUEST
        )
      );
    }
    if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(
        new AppError(
          { field: 'photos', message: `照片最多 ${PET_PHOTO_MAX} 張` },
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
  const data = await petService.createPet(
    req.user,
    req.body || {},
    collectPhotoFiles(req)
  );
  return success(res, data);
});

export const update = asyncHandler(async (req, res) => {
  const data = await petService.updatePet(
    req.user,
    petId(req),
    req.body || {},
    collectPhotoFiles(req)
  );
  return success(res, data);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await petService.removePet(req.user, petId(req));
  return success(res, data);
});
