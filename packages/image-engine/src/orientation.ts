import type { Size } from './geometry'

/** How a picture is turned before it is cropped. */
export interface Orientation {
  /** Clockwise quarter turns: 0 to 3. */
  turns: number
  /** Mirrored left to right, as seen after the quarter turns. */
  flipX: boolean
  /** Mirrored top to bottom, as seen after the quarter turns. */
  flipY: boolean
  /** Fine rotation in degrees, for levelling a tilted horizon. Positive is clockwise. */
  straighten: number
}

export const uprightOrientation: Orientation = { turns: 0, flipX: false, flipY: false, straighten: 0 }

/** Size of the picture after its quarter turns: odd turns swap width and height. */
export function orientedSize(width: number, height: number, turns: number): Size {
  return ((turns % 4) + 4) % 2 === 1 ? { width: height, height: width } : { width, height }
}

/**
 * How much a picture must be enlarged, after being rotated by `degrees` about its centre,
 * to still cover its own original frame with no empty corners.
 */
export function coverScale(width: number, height: number, degrees: number): number {
  const radians = (Math.abs(degrees) * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))

  return Math.max((width * cos + height * sin) / width, (width * sin + height * cos) / height)
}

/**
 * Draws the picture turned, mirrored and straightened. The drawing fills a frame of
 * `orientedSize(...)` multiplied by `scale`, starting at the context's origin; straightening
 * enlarges the picture just enough that the frame has no empty corners.
 */
export function drawOriented(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  orientation: Orientation,
  scale = 1,
): void {
  const frame = orientedSize(sourceWidth, sourceHeight, orientation.turns)
  const cover = coverScale(frame.width, frame.height, orientation.straighten)

  context.save()
  context.imageSmoothingQuality = 'high'
  context.scale(scale, scale)
  context.translate(frame.width / 2, frame.height / 2)
  // Canvas transforms apply to the picture in reverse order: quarter turns first, then the
  // mirror, then the fine rotation with its enlargement.
  context.rotate((orientation.straighten * Math.PI) / 180)
  context.scale(cover, cover)
  context.scale(orientation.flipX ? -1 : 1, orientation.flipY ? -1 : 1)
  context.rotate((orientation.turns * Math.PI) / 2)
  context.drawImage(source, -sourceWidth / 2, -sourceHeight / 2)
  context.restore()
}
