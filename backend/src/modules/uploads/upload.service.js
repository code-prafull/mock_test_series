import { ApiError } from '../../utils/ApiError.js'
import { logger } from '../../config/logger.js'
import { cloudinary, cloudinaryEnabled, buildImageUrl, UPLOAD_FOLDER } from '../../config/cloudinary.js'

/**
 * Image storage (PRD 6.6 / 8.7 / 12).
 *
 * Every upload is checked three ways before it reaches Cloudinary:
 *   1. declared content type  (browser-reported)
 *   2. file size              (5 MB initial limit)
 *   3. magic bytes             (what the bytes actually are)
 *
 * The declared type and the sniffed type must agree, so renaming a .exe to
 * .png does not get past the gate.
 */

/** PRD 8.7 — JPG, JPEG, PNG, WebP, 5 MB per image. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export { UPLOAD_FOLDER }

const ACCEPTED_TYPES = Object.freeze({
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
})

/** Browsers and older clients disagree on the JPEG type name. */
const MIME_ALIASES = Object.freeze({
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
})

function normaliseMime(raw) {
  const type = String(raw ?? '').toLowerCase().split(';')[0].trim()
  return MIME_ALIASES[type] ?? type
}

/** Reads the leading bytes and returns the type they really encode. */
function sniffImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (buffer.length >= 8 && png.every((byte, index) => buffer[index] === byte)) return 'image/png'
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

function assertConfigured() {
  if (!cloudinaryEnabled) {
    throw new ApiError(503, 'Image storage is not configured on this server', 'UPLOAD_NOT_CONFIGURED')
  }
}

function uploadBuffer(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: UPLOAD_FOLDER, resource_type: 'image', overwrite: false },
      (error, result) => (error ? reject(error) : resolve(result)),
    )
    stream.end(buffer)
  })
}

/** Validates and stores one image, returning the media record we persist. */
export async function storeImage(file) {
  assertConfigured()

  if (!file?.buffer?.length) {
    throw ApiError.badRequest('Choose an image to upload', 'NO_FILE')
  }

  if (file.buffer.length > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest(
      `Image must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller`,
      'FILE_TOO_LARGE',
      { bytes: file.buffer.length, maxBytes: MAX_IMAGE_BYTES },
    )
  }

  const declared = normaliseMime(file.mimetype)
  if (!ACCEPTED_TYPES[declared]) {
    throw ApiError.badRequest(
      `Unsupported image type. Use ${Object.values(ACCEPTED_TYPES).join(', ')}.`,
      'UNSUPPORTED_FILE_TYPE',
      { received: declared || null },
    )
  }

  const sniffed = sniffImageType(file.buffer)
  if (!sniffed) {
    throw ApiError.badRequest('That file does not contain a readable image', 'INVALID_FILE_SIGNATURE')
  }
  if (sniffed !== declared) {
    throw ApiError.badRequest('The file contents do not match the declared image type', 'FILE_TYPE_MISMATCH', {
      declared,
      actual: sniffed,
    })
  }

  try {
    const result = await uploadBuffer(file.buffer)
    return toMedia({
      publicId: result.public_id,
      width: result.width ?? null,
      height: result.height ?? null,
      format: result.format ?? null,
      bytes: result.bytes ?? null,
    })
  } catch (error) {
    logger.error({ err: error }, 'Cloudinary upload failed')
    // Cloudinary failures must not leak the SDK's internals to the client.
    throw new ApiError(502, 'The image could not be stored. Please try again.', 'UPLOAD_FAILED')
  }
}

/** Removes an asset. Only our own folder may be targeted (PRD 6.6). */
export async function removeImage(publicId) {
  assertConfigured()

  if (!publicId.startsWith(`${UPLOAD_FOLDER}/`)) {
    throw ApiError.badRequest('That image does not belong to the question bank', 'INVALID_PUBLIC_ID')
  }

  let result
  try {
    result = await cloudinary.uploader.destroy(publicId, { invalidate: true })
  } catch {
    throw new ApiError(502, 'The image could not be removed. Please try again.', 'DELETE_FAILED')
  }

  // "not found" is already the state the caller asked for.
  if (result?.result !== 'ok' && result?.result !== 'not found') {
    throw new ApiError(502, 'The image could not be removed. Please try again.', 'DELETE_FAILED')
  }

  return { publicId, removed: result.result === 'ok' }
}

/** Maps a stored asset to the media record embedded in a question. */
export function toMedia(asset) {
  return {
    publicId: asset.publicId,
    url: buildImageUrl(asset.publicId),
    width: asset.width ?? null,
    height: asset.height ?? null,
    format: asset.format ?? null,
    bytes: asset.bytes ?? null,
  }
}

export default { storeImage, removeImage, toMedia, MAX_IMAGE_BYTES, UPLOAD_FOLDER }
