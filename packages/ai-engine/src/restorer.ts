import { assertPixelCount, JobCancelledError } from '@morphberry/core'
import { getModelHost } from './host'
import type { BackendPreference } from './messages'
import type { Backend } from './models'
import type { RestoreRequest, RestoreResponse } from './restoreMessages'
import { getRestoreModel } from './restoreModels'

type Reply<T extends RestoreResponse['type']> = Extract<RestoreResponse, { type: T }>

export interface RestoreLoadOptions {
  backend?: BackendPreference
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/**
 * Runs a picture-improving model (denoise or sharpen) on this device, in a worker.
 * The picture is processed tile by tile at full resolution, so it takes longer for
 * larger pictures but never needs more memory than one tile at a time.
 */
export class ImageRestorer {
  private worker: Worker | null = null
  private nextId = 1
  private loaded: { modelId: string; backend: Backend; preference: BackendPreference } | null = null

  private send<T extends 'loaded' | 'result'>(
    request: RestoreRequest,
    transfer: Transferable[],
    expect: T,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<Reply<T>> {
    this.worker ??= new Worker(new URL('./restoreWorker.ts', import.meta.url), { type: 'module' })
    const worker = this.worker

    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onError)
        signal?.removeEventListener('abort', onAbort)
      }

      const onMessage = (event: MessageEvent<RestoreResponse>): void => {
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
        reject(new Error(event.message || 'The image could not be processed.'))
      }

      // A model run cannot be interrupted, so cancelling stops the whole worker.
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
  async load(modelId: string, options: RestoreLoadOptions = {}): Promise<{ backend: Backend; cached: boolean }> {
    const preference = options.backend ?? 'auto'

    if (this.loaded?.modelId === modelId && this.loaded.preference === preference) {
      options.onProgress?.(1)

      return { backend: this.loaded.backend, cached: true }
    }

    this.loaded = null
    const reply = await this.send(
      { type: 'load', id: this.nextId++, model: getRestoreModel(modelId), baseUrl: getModelHost(), backend: preference },
      [],
      'loaded',
      options.onProgress,
      options.signal,
    )
    this.loaded = { modelId, backend: reply.backend, preference }

    return { backend: reply.backend, cached: reply.cached }
  }

  /** Returns the processed pixels, the same size as the picture. */
  async restore(
    image: ImageBitmap,
    options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ): Promise<ImageData> {
    assertPixelCount(image.width, image.height)
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0)

    return this.restorePixels(context.getImageData(0, 0, image.width, image.height), options)
  }

  /**
   * Processes pixels directly. With `outScale` above 1 (and a model that enlarges), the
   * result is that many times larger than the input instead of being shrunk back.
   */
  async restorePixels(
    image: ImageData,
    options: { outScale?: number; onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ): Promise<ImageData> {
    if (!this.loaded) {
      throw new Error('Load a model before processing a picture.')
    }

    const outScale = options.outScale ?? 1
    assertPixelCount(image.width * outScale, image.height * outScale)
    // Send a copy, so the caller's pixels stay usable.
    const pixels = image.data.slice().buffer

    const reply = await this.send(
      { type: 'run', id: this.nextId++, pixels, width: image.width, height: image.height, outScale },
      [pixels],
      'result',
      options.onProgress,
      options.signal,
    )

    return new ImageData(new Uint8ClampedArray(reply.pixels), reply.width, reply.height)
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    this.loaded = null
  }
}
