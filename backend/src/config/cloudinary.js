import { v2 as cloudinary } from 'cloudinary'

import { env, cloudinaryEnabled } from './env.js'

/**
 * Where question and option images live (PRD 6.6).
 * Kept here rather than in the upload service so validators can require the
 * prefix without pulling in the storage implementation.
 */
export const UPLOAD_FOLDER = 'cse-exam/questions'

/**
 * Cloudinary client (PRD 6.6 — question and option images).
 *
 * Only configured when all three credentials are present, so the API can
 * still boot without them and answer with a clear UPLOAD_NOT_CONFIGURED
 * error instead of crashing at import time.
 */
if (cloudinaryEnabled) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  })
}

/**
 * Canonical CDN delivery URL for an asset we uploaded.
 *
 * The URL is derived from the public id on the server rather than accepted
 * from the client (PRD 12 — never accept arbitrary file paths from clients),
 * so a caller cannot store an external link in place of an image.
 */
export function buildImageUrl(publicId) {
  return `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/${publicId}`
}

export { cloudinary, cloudinaryEnabled }
export default cloudinary
