import { assertPixelCount, JobCancelledError } from '@morphberry/core'
import { getModelHost } from './host'
import type { BackendPreference, WorkerRequest, WorkerResponse } from './messages'
import { getModel, type Backend } from './models'
import { inputSize } from './tensor'

export type { BackendPreference } from './messages'
export { configureModelHost } from './host'
export { getModel, models, type Backend, type ModelSpec } from './models'
export { getRestoreModel, restoreDownloadBytes, restoreModels, type RestoreModelSpec } from './restoreModels'
export { ImageRestorer } from './restorer'
export { blendPixels } from './tiles'


export interface LoadOptions {
  backend?: BackendPreference
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

type Reply<T extends WorkerResponse['type']> = Extract<WorkerResponse, { type: T }>

/**
 * Removes image backgrounds with a segmentation model that runs in a worker on this device.
 * The model is downloaded once, verified, and cached for later use and offline work.
 */
export class BackgroundRemover {
  private worker: Worker | null = null
  private nextId = 1
  private loaded: { modelId: string; backend: Backend; preference: BackendPreference } | null = null

  get backend(): Backend | null {
    return this.loaded?.backend ?? null
  }

  private send<T extends 'loaded' | 'result'>(
    request: WorkerRequest,
    transfer: Transferable[],
    expect: T,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<Reply<T>> {
    this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const worker = this.worker

    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onError)
        signal?.removeEventListener('abort', onAbort)
      }

      const onMessage = (event: MessageEvent<WorkerResponse>): void => {
        const reply = event.data

        if (reply.id !== request.id) {
          return
        }

        if (reply.type === 'progress') {
          onProgress?.(reply.fraction)
        } else if (reply.type === 'error') {
          cleanup()
          reject(new Error(reply.message))
        } else if (reply.type === expect) {
          cleanup()
          resolve(reply as Reply<T>)
        }
      }

      const onError = (event: ErrorEvent): void => {
        cleanup()
        this.dispose()
        reject(new Error(event.message || 'Background removal failed.'))
      }

      // Inference cannot be interrupted, so cancelling stops the whole worker.
      const onAbort = (): void => {
        cleanup()
        this.dispose()
        reject(new JobCancelledError())
      }

      if (signal?.aborted) {
        onAbort()

        return
      }

      worker.addEventListener('message', onMessage)
      worker.addEventListener('error', onError)
      signal?.addEventListener('abort', onAbort, { once: true })
      worker.postMessage(request, transfer)
    })
  }

  /** Downloads (first time only) and prepares a model. Returns where it will run. */
  async load(modelId: string, options: LoadOptions = {}): Promise<{ backend: Backend; cached: boolean }> {
    const preference = options.backend ?? 'auto'

    if (this.loaded?.modelId === modelId && this.loaded.preference === preference) {
      options.onProgress?.(1)

      return { backend: this.loaded.backend, cached: true }
    }

    this.loaded = null
    const reply = await this.send(
      { type: 'load', id: this.nextId++, model: getModel(modelId), baseUrl: getModelHost(), backend: preference },
      [],
      'loaded',
      options.onProgress,
      options.signal,
    )
    this.loaded = { modelId, backend: reply.backend, preference }

    return { backend: reply.backend, cached: reply.cached }
  }

  /**
   * Finds the subject of a picture. Returns a canvas the size of the image that is opaque
   * where the subject is and transparent where the background is, with soft edges.
   */
  async subjectMask(image: ImageBitmap, signal?: AbortSignal): Promise<HTMLCanvasElement> {
    if (!this.loaded) {
      throw new Error('Load a model before removing a background.')
    }

    assertPixelCount(image.width, image.height)
    const size = inputSize(getModel(this.loaded.modelId).input, image.width, image.height)

    const scaled = document.createElement('canvas')
    scaled.width = size.width
    scaled.height = size.height
    const scaledContext = scaled.getContext('2d', { willReadFrequently: true })!
    scaledContext.imageSmoothingQuality = 'high'
    scaledContext.drawImage(image, 0, 0, size.width, size.height)
    const pixels = scaledContext.getImageData(0, 0, size.width, size.height).data.buffer

    const reply = await this.send(
      { type: 'run', id: this.nextId++, pixels, width: size.width, height: size.height },
      [pixels],
      'result',
      undefined,
      signal,
    )

    return enlargeMask(new Uint8Array(reply.mask), reply.width, reply.height, image.width, image.height)
  }

  /** Returns a canvas the size of the image, with the background made transparent. */
  async remove(image: ImageBitmap, signal?: AbortSignal): Promise<HTMLCanvasElement> {
    return cutOut(image, await this.subjectMask(image, signal))
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    this.loaded = null
  }
}

/** Scales the model's small mask up to the picture's size, smoothing its edges. */
function enlargeMask(mask: Uint8Array, width: number, height: number, imageWidth: number, imageHeight: number): HTMLCanvasElement {
  const small = document.createElement('canvas')
  small.width = width
  small.height = height
  const pixels = new ImageData(width, height)

  for (let i = 0; i < mask.length; i++) {
    pixels.data[i * 4 + 3] = mask[i]!
  }

  small.getContext('2d')!.putImageData(pixels, 0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = imageWidth
  canvas.height = imageHeight
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(small, 0, 0, imageWidth, imageHeight)

  return canvas
}

/** The picture with everything outside the mask made transparent. */
export function cutOut(image: CanvasImageSource & { width: number; height: number }, mask: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0)
  context.globalCompositeOperation = 'destination-in'
  context.drawImage(mask, 0, 0, image.width, image.height)

  return canvas
}
