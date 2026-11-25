import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import path from 'node:path';
import AppError from './AppError.js';
import { ErrorCode } from '../constants/codes.js';

const REGION = process.env.AWS_REGION || 'ap-northeast-1';
const BUCKET = process.env.S3_BUCKET || 'sailor-images';
const CLOUDFRONT_DOMAIN =
  process.env.CLOUDFRONT_DOMAIN || 'd3308oqn2orcoj.cloudfront.net';
const PET_BUCKET = process.env.PET_S3_BUCKET || 'sailor-pet-photos-973198934864';
const PET_CLOUDFRONT_DOMAIN =
  process.env.PET_CLOUDFRONT_DOMAIN || 'd3facpmrwdgk51.cloudfront.net';

const ALLOWED_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const s3 = new S3Client({ region: REGION });

function publicUrlForKey(key, domain) {
  return `https://${domain}/${key}`;
}

export async function uploadImageBuffer(
  buffer,
  { contentType, folder = 'images', bucket = BUCKET, domain = CLOUDFRONT_DOMAIN } = {}
) {
  if (!buffer?.length) {
    throw new AppError(
      { field: 'image', message: '請選擇圖片' },
      ErrorCode.BAD_REQUEST
    );
  }

  const ext = ALLOWED_TYPES.get(String(contentType || '').toLowerCase());
  if (!ext) {
    throw new AppError(
      { field: 'image', message: '只支援 jpg、png、webp、gif' },
      ErrorCode.BAD_REQUEST
    );
  }

  const key = path.posix.join(
    folder,
    `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`
  );

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return {
    key,
    url: publicUrlForKey(key, domain),
  };
}

export function uploadPetImageBuffer(buffer, contentType) {
  return uploadImageBuffer(buffer, {
    contentType,
    folder: 'pets',
    bucket: PET_BUCKET,
    domain: PET_CLOUDFRONT_DOMAIN,
  });
}
