import { boxBlur } from '@morphberry/image-engine'
import type { Box } from './geometry'
import { alphaBounds, type PixelBox } from './maskMath'

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect'

/**
 * A pixel selection stored as an opacity mask: opaque where selected, transparent
 * elsewhere. Marquee and lasso shapes are painted into it, so they can be freely
 * combined. Very large photos use a reduced-size mask to keep memory use bounded.
 */
export class SelectionMask {
  readonly canvas: HTMLCanvasElement
  /** Mask pixels per image pixel (1 unless the image is larger than the mask limit). */
  readonly scale: number
  /** Increases on every change, so dependants know when to refresh. */
  version = 0

  private readonly context: CanvasRenderingContext2D
  private pixelBounds: PixelBox | null = null
  private featherCache: { version: number; feather: number; canvas: HTMLCanvasElement } | null = null

  constructor(
    private readonly imageWidth: number,
    private readonly imageHeight: number,
    maxSide = 2048,
  ) {
    this.scale = Math.min(1, maxSide / Math.max(imageWidth, imageHeight))
    this.canvas = document.createElement('canvas')
    this.canvas.width = Math.max(1, Math.round(imageWidth * this.scale))
    this.canvas.height = Math.max(1, Math.round(imageHeight * this.scale))
    this.context = this.canvas.getContext('2d', { willReadFrequently: true })!
  }

  get isEmpty(): boolean {
    return this.pixelBounds === null
  }

  /** The selected area's bounding box in image pixels, grown by `padding` and kept inside the image. */
  bounds(padding = 0): Box | null {
    const box = this.pixelBounds

    if (!box) {
      return null
    }

    const left = Math.max(0, Math.floor(box.x / this.scale - padding))
    const top = Math.max(0, Math.floor(box.y / this.scale - padding))
    const right = Math.min(this.imageWidth, Math.ceil((box.x + box.width) / this.scale + padding))
    const bottom = Math.min(this.imageHeight, Math.ceil((box.y + box.height) / this.scale + padding))

    return { x: left, y: top, width: right - left, height: bottom - top }
  }

  /**
   * Paints a shape into the selection. `draw` receives a context in image coordinates
   * and should fill the shape.
   */
  combine(draw: (context: CanvasRenderingContext2D) => void, mode: SelectionMode): void {
    const shape = document.createElement('canvas')
    shape.width = this.canvas.width
    shape.height = this.canvas.height
    const shapeContext = shape.getContext('2d')!
    shapeContext.scale(this.scale, this.scale)
    shapeContext.fillStyle = '#000'
    draw(shapeContext)

    if (mode === 'replace') {
      this.context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    }

    this.context.globalCompositeOperation =
      mode === 'subtract' ? 'destination-out' : mode === 'intersect' ? 'destination-in' : 'source-over'
    this.context.drawImage(shape, 0, 0)
    this.context.globalCompositeOperation = 'source-over'
    this.changed()
  }

  selectAll(): void {
    this.context.fillStyle = '#000'
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height)
    this.changed()
  }

  clear(): void {
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.changed()
  }

  invert(): void {
    // "xor" against a full opaque layer turns every opacity value a into 1 − a.
    this.context.globalCompositeOperation = 'xor'
    this.context.fillStyle = '#000'
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height)
    this.context.globalCompositeOperation = 'source-over'
    this.changed()
  }

  /**
   * The same selection after the picture has been turned or mirrored: `matrix` maps old
   * picture coordinates to new ones, and the new picture is width × height.
   */
  transformed(matrix: readonly number[], width: number, height: number): SelectionMask {
    const next = new SelectionMask(width, height)
    const ratio = next.scale / this.scale
    // Masks may be stored smaller than the picture, so the matrix is rescaled at both ends.
    next.context.setTransform(
      matrix[0]! * ratio,
      matrix[1]! * ratio,
      matrix[2]! * ratio,
      matrix[3]! * ratio,
      matrix[4]! * next.scale,
      matrix[5]! * next.scale,
    )
    next.context.drawImage(this.canvas, 0, 0)
    next.context.setTransform(1, 0, 0, 1, 0, 0)
    next.changed()

    return next
  }

  private changed(): void {
    const data = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height).data
    this.pixelBounds = alphaBounds(data, this.canvas.width, this.canvas.height)
    this.version++
  }

  /** The mask with its edge softened by `feather` image pixels. */
  feathered(feather: number): HTMLCanvasElement {
    const radius = Math.round((feather * this.scale) / 2)

    if (radius < 1) {
      return this.canvas
    }

    if (this.featherCache?.version === this.version && this.featherCache.feather === feather) {
      return this.featherCache.canvas
    }

    const image = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height)
    boxBlur(image.data, image.width, image.height, radius)

    const soft = document.createElement('canvas')
    soft.width = this.canvas.width
    soft.height = this.canvas.height
    soft.getContext('2d')!.putImageData(image, 0, 0)
    this.featherCache = { version: this.version, feather, canvas: soft }

    return soft
  }
}
