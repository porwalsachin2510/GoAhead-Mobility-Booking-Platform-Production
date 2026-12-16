import { v2 as cloudinary } from 'cloudinary'
import { env } from '../config/env.js'
import { HttpError } from './http.js'

let configured = false

function client() {
  const { cloudName, apiKey, apiSecret } = env.cloudinary
  if (!cloudName || !apiKey || !apiSecret) throw new HttpError(503, 'File storage is not configured')
  if (!configured) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
    configured = true
  }
  return cloudinary
}

// Images go through the image pipeline; PDFs and spreadsheets are stored as raw files so
// delivery isn't affected by Cloudinary's PDF delivery restrictions.
const resourceTypeFor = (mimeType) => (mimeType.startsWith('image/') ? 'image' : 'raw')

export function uploadPrivateFile(buffer, { mimeType, folder, fileName }) {
  const cld = client()
  const resourceType = resourceTypeFor(mimeType)
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 60)
  const ext = fileName.split('.').pop()?.toLowerCase()
  return new Promise((resolve, reject) => {
    const stream = cld.uploader.upload_stream(
      {
        folder: `${env.cloudinary.folder}/${folder}`,
        resource_type: resourceType,
        type: 'authenticated',
        public_id: resourceType === 'raw' ? `${base}_${Date.now()}.${ext}` : `${base}_${Date.now()}`,
        overwrite: false,
      },
      (err, result) => (err ? reject(new HttpError(502, `Upload failed: ${err.message}`)) : resolve({ publicId: result.public_id, resourceType, format: result.format, bytes: result.bytes, version: result.version })),
    )
    stream.end(buffer)
  })
}

export function signedFileUrl({ publicId, resourceType, format }) {
  const cld = client()
  return cld.url(publicId, {
    resource_type: resourceType,
    type: 'authenticated',
    sign_url: true,
    secure: true,
    format: resourceType === 'raw' ? undefined : format,
  })
}

export async function deleteFile({ publicId, resourceType }) {
  try {
    await client().uploader.destroy(publicId, { resource_type: resourceType, type: 'authenticated', invalidate: true })
  } catch (err) {
    console.error('[storage] delete failed', err.message)
  }
}
