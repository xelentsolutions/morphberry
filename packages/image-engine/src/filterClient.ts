import { JobCancelledError } from '@morphberry/core'
import type { FilterSpec } from './filters'
import type { FilterRequest, FilterResponse } from './filterWorker'

/**
 * Applies a filter to a copy of the pixels in a worker, so large pictures do not freeze
 * the page. Cancelling stops the worker straight away.
 */
export function runFilter(image: ImageData, spec: FilterSpec, signal?: AbortSignal): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./filterWorker.ts', import.meta.url), { type: 'module' })

    const finish = (): void => {
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
    }

    const onAbort = (): void => {
      finish()
      reject(new JobCancelledError())
    }

    if (signal?.aborted) {
      onAbort()

      return
    }

    signal?.addEventListener('abort', onAbort, { once: true })

    worker.addEventListener('message', (event: MessageEvent<FilterResponse>) => {
      finish()

      if (event.data.ok) {
        resolve(new ImageData(new Uint8ClampedArray(event.data.pixels), image.width, image.height))
      } else {
        reject(new Error(event.data.message))
      }
    })

    worker.addEventListener('error', (event) => {
      finish()
      reject(new Error(event.message || 'The filter could not be applied.'))
    })

    const pixels = image.data.slice().buffer
    const request: FilterRequest = { pixels, width: image.width, height: image.height, spec }
    worker.postMessage(request, [pixels])
  })
}
