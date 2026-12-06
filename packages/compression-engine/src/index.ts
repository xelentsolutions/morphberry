import { JobCancelledError, type JobContext } from '@morphberry/core'
import type { CompressFormat, CompressRequest, CompressResponse } from './messages'

export type { CompressFormat } from './messages'

/**
 * Encodes pixels with MozJPEG, WebP or OxiPNG in a worker so the page stays responsive.
 * Pass `pngColors` for lossy PNG: the image is reduced to that many colours first.
 * Cancelling terminates the worker.
 */
export function compressImage(
  image: ImageData,
  format: CompressFormat,
  quality: number,
  context?: JobContext,
  options: { pngColors?: number } = {},
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

    const finish = (): void => {
      worker.terminate()
      context?.signal.removeEventListener('abort', onAbort)
    }

    const onAbort = (): void => {
      finish()
      reject(new JobCancelledError())
    }

    context?.signal.addEventListener('abort', onAbort, { once: true })

    worker.addEventListener('message', (event: MessageEvent<CompressResponse>) => {
      finish()

      if (event.data.ok) {
        resolve(new Uint8Array(event.data.bytes))
      } else {
        reject(new Error(event.data.message))
      }
    })

    worker.addEventListener('error', (event) => {
      finish()
      reject(new Error(event.message || 'Compression failed.'))
    })

    // Copy the pixels so the caller's ImageData stays usable after the transfer.
    const pixels = image.data.slice().buffer
    const request: CompressRequest = { pixels, width: image.width, height: image.height, format, quality, pngColors: options.pngColors }
    worker.postMessage(request, [pixels])
  })
}
