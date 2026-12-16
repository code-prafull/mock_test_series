import { http } from '../http'

/**
 * Question and option image storage (PRD 6.6).
 *
 * The multipart header here is load-bearing, not decoration. The axios
 * instance defaults to `application/json`, and axios's transformRequest
 * serialises FormData into JSON whenever it sees that content type — the
 * file never reaches the wire and the server reports NO_FILE. Declaring
 * multipart keeps the payload intact; the adapter then clears it so the
 * browser can write the boundary.
 */
export const uploadsApi = {
  image: (file) => {
    const form = new FormData()
    form.append('image', file)
    return http.post('/uploads/image', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },

  /** Explicit cleanup path — questions never delete media on their own. */
  removeImage: (publicId) => http.delete(`/uploads/image/${encodeURIComponent(publicId)}`),
}

export default uploadsApi
