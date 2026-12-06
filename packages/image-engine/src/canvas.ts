import { assertPixelCount } from '@morphberry/core'
import type { Rect } from './geometry'
import type { OutputFormat } from './resize'

/** Draws a bitmap (or a rectangle of it) onto a new canvas, optionally scaled. */
export function bitmapToCanvas(source: ImageBitmap, rect?: Rect, scale = 1): HTMLCanvasElement {
  const area = rect ?? { x: 0, y: 0, width: source.width, height: source.height }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(area.width * scale))
  canvas.height = Math.max(1, Math.round(area.height * scale))
  assertPixelCount(canvas.width, canvas.height)

  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height)

  return canvas
}

/** Draws the bitmap and lets `edit` change its pixels in place. */
export function editPixels(
  source: ImageBitmap,
  edit: (image: ImageData) => void,
  scale = 1,
): HTMLCanvasElement {
  const canvas = bitmapToCanvas(source, undefined, scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  edit(image)
  context.putImageData(image, 0, 0)

  return canvas
}

/** JPEG has no alpha channel, so transparency is flattened onto white instead of black. */
export function flattenOnWhite(source: HTMLCanvasElement | ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0)

  return canvas
}

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  format: OutputFormat,
  quality: number,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, quality))

  if (!blob) {
    throw new Error('The image could not be encoded.')
  }

  return new Uint8Array(await blob.arrayBuffer())
}
