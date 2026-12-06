/// <reference lib="webworker" />
import type { CompressRequest, CompressResponse } from './messages'

async function compressPng(request: CompressRequest): Promise<ArrayBuffer> {
  const optimise = (await import('@jsquash/oxipng/optimise')).default

  if (!request.pngColors) {
    // Lossless: every pixel is kept exactly.
    return optimise(new ImageData(new Uint8ClampedArray(request.pixels), request.width, request.height), { level: 2 })
  }

  // Lossy: cut the image down to a small colour palette (what TinyPNG does), write it
  // as a palette PNG, then let OxiPNG squeeze that file further without more loss.
  const UPNG = await import('upng-js')
  const colors = Math.min(256, Math.max(2, Math.round(request.pngColors)))
  const quantised = UPNG.encode([request.pixels], request.width, request.height, colors)

  return optimise(quantised, { level: 2 })
}

async function compress(request: CompressRequest): Promise<ArrayBuffer> {
  if (request.format === 'image/png') {
    return compressPng(request)
  }

  const image = new ImageData(new Uint8ClampedArray(request.pixels), request.width, request.height)
  const quality = Math.round(request.quality * 100)

  return request.format === 'image/jpeg'
    ? (await import('@jsquash/jpeg/encode')).default(image, { quality })
    : (await import('@jsquash/webp/encode')).default(image, { quality })
}

self.addEventListener('message', (event: MessageEvent<CompressRequest>) => {
  compress(event.data).then(
    (bytes) => {
      const response: CompressResponse = { ok: true, bytes }
      self.postMessage(response, [bytes])
    },
    (error: unknown) => {
      const response: CompressResponse = {
        ok: false,
        message: error instanceof Error ? error.message : 'Compression failed.',
      }
      self.postMessage(response)
    },
  )
})
