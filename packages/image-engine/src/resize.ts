import { assertFileSize, assertPixelCount, throwIfCancelled, type JobContext } from '@morphberry/core'
import Pica from 'pica'
import { flattenOnWhite } from './canvas'
import type { Size } from './geometry'

export type OutputFormat = 'image/jpeg' | 'image/png' | 'image/webp'

export interface ResizeOptions extends Size {
  format: OutputFormat
  /** 0–1; ignored for PNG. */
  quality: number
}

export class UnsupportedImageError extends Error {
  constructor() {
    super('This image could not be opened. The format may be unsupported or the file damaged.')
    this.name = 'UnsupportedImageError'
  }
}

/** Decodes an image, applying EXIF orientation. Caller must close() the bitmap. */
export async function decodeImage(bytes: Uint8Array, type: string): Promise<ImageBitmap> {
  assertFileSize(bytes.byteLength)

  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }), {
      imageOrientation: 'from-image',
    })
  } catch {
    throw new UnsupportedImageError()
  }

  assertPixelCount(bitmap.width, bitmap.height)

  return bitmap
}

let pica: ReturnType<typeof Pica> | undefined

export async function resizeImage(
  source: ImageBitmap,
  options: ResizeOptions,
  context?: JobContext,
): Promise<Uint8Array> {
  assertPixelCount(options.width, options.height)
  pica ??= Pica()

  const target = document.createElement('canvas')
  target.width = options.width
  target.height = options.height

  // JPEG has no alpha channel, so flatten transparency onto white instead of black.
  const flatten = options.format === 'image/jpeg'
  const input = flatten ? flattenOnWhite(source) : source

  context?.progress(0.1)
  await pica.resize(input, target, {
    cancelToken: context ? cancelToken(context.signal) : undefined,
  })
  context?.progress(0.8)

  if (context) {
    throwIfCancelled(context.signal)
  }

  const blob = await pica.toBlob(target, options.format, options.quality)

  return new Uint8Array(await blob.arrayBuffer())
}


function cancelToken(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
  })
}
