import multer from 'multer'

import { ok, created } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import * as service from './upload.service.js'

/**
 * Multipart receives the file in memory and hands the buffer straight to
 * Cloudinary — no temporary file is written to disk (PRD 12 — file upload
 * validation, request-size limits).
 */
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: service.MAX_IMAGE_BYTES, files: 1 },
}).single('image')

function parseMultipart(req, res) {
  return new Promise((resolve, reject) => {
    receive(req, res, (error) => (error ? reject(error) : resolve()))
  })
}

/** POST /uploads/image — question or option image. */
export const uploadImage = asyncHandler(async (req, res) => {
  await parseMultipart(req, res)
  const media = await service.storeImage(req.file)
  return created(res, media, 'Image uploaded')
})

/** DELETE /uploads/image/:publicId — explicit cleanup for authorised users. */
export const destroyImage = asyncHandler(async (req, res) => {
  const result = await service.removeImage(req.params.publicId)
  return ok(res, result, 'Image removed')
})

export default { uploadImage, destroyImage }
