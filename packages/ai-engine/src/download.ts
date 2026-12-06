import type { ModelFile } from './models'

const cacheName = 'morphberry-models-v1'

export class ModelDownloadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModelDownloadError'
  }
}

async function sha256(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)

  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(cacheName)
  } catch {
    return null
  }
}

/**
 * Returns the model file, from the local cache when a verified copy exists.
 * A fresh download is checked against its SHA-256 before it is stored or used.
 */
export async function loadModelFile(
  url: string,
  file: ModelFile,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ buffer: ArrayBuffer; cached: boolean }> {
  const cache = await openCache()
  const hit = await cache?.match(url)

  if (hit) {
    const buffer = await hit.arrayBuffer()

    if ((await sha256(buffer)) === file.sha256) {
      onProgress(1)

      return { buffer, cached: true }
    }

    await cache?.delete(url)
  }

  let response: Response

  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }

    throw new ModelDownloadError('The model could not be downloaded. Check your internet connection and try again.')
  }

  if (!response.ok || !response.body) {
    throw new ModelDownloadError(`The model could not be downloaded (server answered ${response.status}).`)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) {
      break
    }

    chunks.push(value)
    received += value.byteLength
    onProgress(Math.min(0.99, received / file.bytes))
  }

  const bytes = new Uint8Array(received)
  let offset = 0

  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  if ((await sha256(bytes.buffer)) !== file.sha256) {
    throw new ModelDownloadError('The downloaded model did not pass its integrity check. Please try again.')
  }

  try {
    await cache?.put(url, new Response(bytes.buffer, { headers: { 'content-type': 'application/octet-stream' } }))
  } catch {
    // Storage may be full or unavailable; the model still works for this session.
  }

  onProgress(1)

  return { buffer: bytes.buffer, cached: false }
}
