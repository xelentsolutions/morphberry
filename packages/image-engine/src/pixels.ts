import { clampRect, type Rect } from './geometry'

export interface Adjustments {
  /** Each value ranges from -100 to 100; 0 leaves the image unchanged. */
  brightness: number
  contrast: number
  saturation: number
}

/** Applies brightness, contrast and saturation to RGBA pixels in place. */
export function adjustPixels(data: Uint8ClampedArray, adjustments: Adjustments): void {
  const { brightness, contrast, saturation } = adjustments

  if (brightness === 0 && contrast === 0 && saturation === 0) {
    return
  }

  const offset = brightness * 1.275
  const c = contrast * 1.5
  const contrastFactor = (259 * (c + 255)) / (255 * (259 - c))
  const saturationFactor = 1 + saturation / 100

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]!
    let g = data[i + 1]!
    let b = data[i + 2]!

    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = gray + (r - gray) * saturationFactor
    g = gray + (g - gray) * saturationFactor
    b = gray + (b - gray) * saturationFactor

    data[i] = contrastFactor * (r - 128) + 128 + offset
    data[i + 1] = contrastFactor * (g - 128) + 128 + offset
    data[i + 2] = contrastFactor * (b - 128) + 128 + offset
  }
}

/**
 * Blurs RGBA pixels in place with box-blur passes. Three passes (the default) are a close
 * match for a Gaussian; one pass is a plain box blur. When a region is given, only pixels
 * inside it change.
 */
export function boxBlur(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  region?: Rect,
  passes = 3,
): void {
  const r = Math.round(radius)

  if (r < 1 || width < 1 || height < 1) {
    return
  }

  const area = clampRect(region ?? { x: 0, y: 0, width, height }, { width, height })
  blurLines(data, width, area, r, true, passes)
  blurLines(data, width, area, r, false, passes)
}

function blurLines(
  data: Uint8ClampedArray,
  stride: number,
  area: Rect,
  radius: number,
  horizontal: boolean,
  passes: number,
): void {
  const length = horizontal ? area.width : area.height
  const lines = horizontal ? area.height : area.width
  const step = horizontal ? 4 : stride * 4
  let current = new Float32Array(length * 4)
  let next = new Float32Array(length * 4)

  for (let line = 0; line < lines; line++) {
    const start = horizontal
      ? ((area.y + line) * stride + area.x) * 4
      : (area.y * stride + area.x + line) * 4

    // Work on premultiplied colour so transparent pixels do not darken their neighbours.
    for (let i = 0, p = start; i < length; i++, p += step) {
      const alpha = data[p + 3]!
      const weight = alpha / 255
      current[i * 4] = data[p]! * weight
      current[i * 4 + 1] = data[p + 1]! * weight
      current[i * 4 + 2] = data[p + 2]! * weight
      current[i * 4 + 3] = alpha
    }

    for (let pass = 0; pass < passes; pass++) {
      boxLine(current, next, length, radius)
      ;[current, next] = [next, current]
    }

    for (let i = 0, p = start; i < length; i++, p += step) {
      const alpha = current[i * 4 + 3]!
      const scale = alpha > 0 ? 255 / alpha : 0
      data[p] = current[i * 4]! * scale
      data[p + 1] = current[i * 4 + 1]! * scale
      data[p + 2] = current[i * 4 + 2]! * scale
      data[p + 3] = alpha
    }
  }
}

function boxLine(source: Float32Array, target: Float32Array, length: number, radius: number): void {
  const window = radius * 2 + 1
  const last = length - 1

  for (let channel = 0; channel < 4; channel++) {
    let sum = 0

    for (let k = -radius; k <= radius; k++) {
      sum += source[Math.min(last, Math.max(0, k)) * 4 + channel]!
    }

    for (let i = 0; i < length; i++) {
      target[i * 4 + channel] = sum / window
      const entering = Math.min(last, i + radius + 1)
      const leaving = Math.max(0, i - radius)
      sum += source[entering * 4 + channel]! - source[leaving * 4 + channel]!
    }
  }
}
