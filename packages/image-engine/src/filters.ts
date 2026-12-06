import { boxBlur } from './pixels'

export type BlurShape = 'diamond' | 'triangle' | 'hexagon'

/** One filter and its settings. Distances are in pixels of the full-size picture. */
export type FilterSpec =
  | { kind: 'average' }
  | { kind: 'blur' }
  | { kind: 'blur-more' }
  | { kind: 'box'; radius: number }
  | { kind: 'gaussian'; radius: number }
  | { kind: 'lens'; radius: number }
  | { kind: 'shape'; radius: number; shape: BlurShape }
  | { kind: 'motion'; angle: number; distance: number }
  | { kind: 'radial'; amount: number; mode: 'spin' | 'zoom' }
  | { kind: 'smart'; radius: number; threshold: number }
  | { kind: 'surface'; radius: number; threshold: number }
  | { kind: 'skin'; blur: number; smoothness: number }
  /** Sharpens by exaggerating the difference from a blurred copy. `amount` is 0–300 (percent). */
  | { kind: 'unsharp'; radius: number; amount: number }

export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** Replaces every pixel with the average colour of the picture. */
function average({ data }: Pixels): void {
  let r = 0
  let g = 0
  let b = 0
  let a = 0

  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    r += data[i]! * alpha
    g += data[i + 1]! * alpha
    b += data[i + 2]! * alpha
    a += alpha
  }

  if (a === 0) {
    return
  }

  for (let i = 0; i < data.length; i += 4) {
    data[i] = r / a
    data[i + 1] = g / a
    data[i + 2] = b / a
  }
}

/** Half-width of each row of a blur kernel, from the top row to the bottom row. */
export function kernelRows(shape: 'disc' | BlurShape, radius: number): number[] {
  const r = Math.max(0, Math.round(radius))
  const rows: number[] = []

  for (let dy = -r; dy <= r; dy++) {
    const t = r === 0 ? 0 : Math.abs(dy) / r

    switch (shape) {
      case 'disc':
        rows.push(Math.round(Math.sqrt(Math.max(0, r * r - dy * dy))))
        break
      case 'diamond':
        rows.push(r - Math.abs(dy))
        break
      case 'triangle':
        // Point at the top, full width at the bottom.
        rows.push(Math.round(((dy + r) / Math.max(1, 2 * r)) * r))
        break
      case 'hexagon':
        rows.push(Math.round(r * (1 - t / 2)))
        break
    }
  }

  return rows
}

/**
 * Blurs with a kernel described row by row, which is how the disc (lens) and shape blurs
 * are made. Uses running totals per row, so the cost grows with the kernel's height
 * rather than its area.
 */
function kernelBlur({ data, width, height }: Pixels, rows: number[]): void {
  const radius = (rows.length - 1) / 2

  if (radius < 1) {
    return
  }

  const stride = (width + 1) * 4
  // Running totals of each needed row, colours weighted by opacity so transparent pixels do not bleed.
  const totals = new Map<number, Float32Array>()
  const rowTotals = (y: number): Float32Array => {
    let row = totals.get(y)

    if (!row) {
      row = new Float32Array(stride)

      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const alpha = data[i + 3]!
        row[(x + 1) * 4] = row[x * 4]! + (data[i]! * alpha) / 255
        row[(x + 1) * 4 + 1] = row[x * 4 + 1]! + (data[i + 1]! * alpha) / 255
        row[(x + 1) * 4 + 2] = row[x * 4 + 2]! + (data[i + 2]! * alpha) / 255
        row[(x + 1) * 4 + 3] = row[x * 4 + 3]! + alpha
      }

      totals.set(y, row)
    }

    return row
  }

  const output = new Uint8ClampedArray(data.length)
  const sums = new Float32Array(width * 4)
  const counts = new Float32Array(width)

  for (let y = 0; y < height; y++) {
    sums.fill(0)
    counts.fill(0)

    for (let k = 0; k < rows.length; k++) {
      const sourceY = y + k - radius
      const half = rows[k]!

      if (sourceY < 0 || sourceY >= height || half < 0) {
        continue
      }

      const row = rowTotals(sourceY)

      for (let x = 0; x < width; x++) {
        const from = Math.max(0, x - half) * 4
        const to = (Math.min(width - 1, x + half) + 1) * 4
        sums[x * 4] = sums[x * 4]! + row[to]! - row[from]!
        sums[x * 4 + 1] = sums[x * 4 + 1]! + row[to + 1]! - row[from + 1]!
        sums[x * 4 + 2] = sums[x * 4 + 2]! + row[to + 2]! - row[from + 2]!
        sums[x * 4 + 3] = sums[x * 4 + 3]! + row[to + 3]! - row[from + 3]!
        counts[x] = counts[x]! + (to - from) / 4
      }
    }

    // Rows that have scrolled out of the kernel are no longer needed.
    totals.delete(y - radius)

    for (let x = 0; x < width; x++) {
      const alpha = sums[x * 4 + 3]!
      const o = (y * width + x) * 4

      if (alpha > 0) {
        output[o] = (sums[x * 4]! / alpha) * 255
        output[o + 1] = (sums[x * 4 + 1]! / alpha) * 255
        output[o + 2] = (sums[x * 4 + 2]! / alpha) * 255
        output[o + 3] = alpha / counts[x]!
      }
    }
  }

  data.set(output)
}

/** Averages each pixel with others at fixed offsets from it (given per sample by `offset`). */
function sampleBlur(
  { data, width, height }: Pixels,
  samples: number,
  offset: (x: number, y: number, sample: number) => [number, number],
): void {
  const source = new Uint8ClampedArray(data)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0

      for (let s = 0; s < samples; s++) {
        const [px, py] = offset(x, y, s)
        const sx = Math.min(width - 1, Math.max(0, Math.round(px)))
        const sy = Math.min(height - 1, Math.max(0, Math.round(py)))
        const i = (sy * width + sx) * 4
        const alpha = source[i + 3]!
        r += source[i]! * alpha
        g += source[i + 1]! * alpha
        b += source[i + 2]! * alpha
        a += alpha
      }

      const o = (y * width + x) * 4

      if (a > 0) {
        data[o] = r / a
        data[o + 1] = g / a
        data[o + 2] = b / a
      }

      data[o + 3] = a / samples
    }
  }
}

function motionBlur(pixels: Pixels, angle: number, distance: number): void {
  const length = Math.max(0, distance)

  if (length < 1) {
    return
  }

  // Long streaks use spaced-out samples so the cost stays bounded.
  const samples = Math.min(64, Math.max(2, Math.round(length) + 1))
  const radians = (angle * Math.PI) / 180
  const stepX = (Math.cos(radians) * length) / (samples - 1)
  const stepY = (-Math.sin(radians) * length) / (samples - 1)
  const middle = (samples - 1) / 2

  sampleBlur(pixels, samples, (x, y, s) => [x + (s - middle) * stepX, y + (s - middle) * stepY])
}

function radialBlur(pixels: Pixels, amount: number, mode: 'spin' | 'zoom'): void {
  const strength = Math.min(100, Math.max(0, amount)) / 100

  if (strength === 0) {
    return
  }

  const samples = 24
  const centreX = (pixels.width - 1) / 2
  const centreY = (pixels.height - 1) / 2
  const middle = (samples - 1) / 2

  if (mode === 'zoom') {
    // Samples lie along the line from the centre through the pixel.
    sampleBlur(pixels, samples, (x, y, s) => {
      const scale = 1 + ((s - middle) / samples) * strength * 0.5

      return [centreX + (x - centreX) * scale, centreY + (y - centreY) * scale]
    })
  } else {
    // Samples lie on the circle around the centre that passes through the pixel.
    sampleBlur(pixels, samples, (x, y, s) => {
      const turn = ((s - middle) / samples) * strength * 0.6
      const cos = Math.cos(turn)
      const sin = Math.sin(turn)
      const dx = x - centreX
      const dy = y - centreY

      return [centreX + dx * cos - dy * sin, centreY + dx * sin + dy * cos]
    })
  }
}

/**
 * Blurs flat areas while leaving edges alone: each pixel moves towards its blurred value
 * only if the two are close. `hard` switches between all-or-nothing (smart blur) and a
 * gradual fade (surface blur).
 */
export function selectiveBlur(pixels: Pixels, radius: number, threshold: number, hard: boolean): void {
  const { data, width, height } = pixels

  if (radius < 1 || threshold <= 0) {
    return
  }

  const blurred = new Uint8ClampedArray(data)
  boxBlur(blurred, width, height, radius)

  for (let i = 0; i < data.length; i += 4) {
    const difference = Math.max(
      Math.abs(blurred[i]! - data[i]!),
      Math.abs(blurred[i + 1]! - data[i + 1]!),
      Math.abs(blurred[i + 2]! - data[i + 2]!),
    )
    const weight = hard ? (difference <= threshold ? 1 : 0) : Math.max(0, 1 - difference / (threshold * 2))

    data[i] = data[i]! + (blurred[i]! - data[i]!) * weight
    data[i + 1] = data[i + 1]! + (blurred[i + 1]! - data[i + 1]!) * weight
    data[i + 2] = data[i + 2]! + (blurred[i + 2]! - data[i + 2]!) * weight
  }
}

/** How strongly a colour looks like skin, from 0 to 1, across a wide range of skin tones. */
export function skinLikeness(r: number, g: number, b: number): number {
  // Skin of every shade falls in a compact region once brightness is set aside (the Cb/Cr plane).
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
  const brightness = 0.299 * r + 0.587 * g + 0.114 * b
  const fade = (value: number, low: number, high: number, margin: number): number =>
    Math.min(1, Math.max(0, Math.min(value - (low - margin), high + margin - value) / margin))

  return fade(cb, 77, 127, 10) * fade(cr, 133, 173, 4) * fade(brightness, 40, 250, 25)
}

/**
 * Skin smoothing: softens skin-coloured areas while keeping edges such as eyes, lips and
 * hair. `blur` (0–100) sets how wide the smoothing reaches; `smoothness` (−50 to 50) how
 * much fine texture is removed.
 */
function smoothSkin(pixels: Pixels, blur: number, smoothness: number): void {
  const { data, width, height } = pixels
  // Tied to the picture's size, so a preview and the full-size result look the same.
  const radius = Math.max(1, (Math.min(100, Math.max(0, blur)) / 100) * 0.016 * Math.max(width, height))
  // Kept low so that only gentle variations (pores, blemishes) are evened out, not eyes or lips.
  const threshold = 8 + Math.min(50, Math.max(-50, smoothness)) * 0.12

  const mask = new Uint8ClampedArray(data.length)

  for (let i = 0; i < data.length; i += 4) {
    mask[i + 3] = skinLikeness(data[i]!, data[i + 1]!, data[i + 2]!) * 255
  }

  // Soften the mask so smoothing fades out at the edge of the skin instead of stopping dead.
  boxBlur(mask, width, height, Math.max(1, radius / 2))

  const smoothed: Pixels = { data: new Uint8ClampedArray(data), width, height }
  selectiveBlur(smoothed, radius, threshold, false)

  for (let i = 0; i < data.length; i += 4) {
    const weight = mask[i + 3]! / 255
    data[i] = data[i]! + (smoothed.data[i]! - data[i]!) * weight
    data[i + 1] = data[i + 1]! + (smoothed.data[i + 1]! - data[i + 1]!) * weight
    data[i + 2] = data[i + 2]! + (smoothed.data[i + 2]! - data[i + 2]!) * weight
  }
}

/** Unsharp mask: each pixel is pushed away from its blurred value, which makes edges crisper. */
function unsharpMask({ data, width, height }: Pixels, radius: number, amount: number): void {
  const strength = Math.max(0, amount) / 100

  if (radius < 0.5 || strength === 0) {
    return
  }

  const blurred = new Uint8ClampedArray(data)
  boxBlur(blurred, width, height, Math.max(1, radius))

  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i]! + (data[i]! - blurred[i]!) * strength
    data[i + 1] = data[i + 1]! + (data[i + 1]! - blurred[i + 1]!) * strength
    data[i + 2] = data[i + 2]! + (data[i + 2]! - blurred[i + 2]!) * strength
  }
}

/**
 * Applies a filter to pixels in place. `scale` shrinks pixel distances for a reduced-size
 * preview, so the preview shows what the full-size result will look like.
 */
export function applyFilter(pixels: Pixels, spec: FilterSpec, scale = 1): void {
  const { data, width, height } = pixels

  switch (spec.kind) {
    case 'average':
      average(pixels)
      break
    case 'blur':
      boxBlur(data, width, height, Math.max(1, 1 * scale), undefined, 1)
      break
    case 'blur-more':
      boxBlur(data, width, height, Math.max(1, 2 * scale), undefined, 2)
      break
    case 'box':
      boxBlur(data, width, height, spec.radius * scale, undefined, 1)
      break
    case 'gaussian':
      boxBlur(data, width, height, spec.radius * scale)
      break
    case 'lens':
      kernelBlur(pixels, kernelRows('disc', spec.radius * scale))
      break
    case 'shape':
      kernelBlur(pixels, kernelRows(spec.shape, spec.radius * scale))
      break
    case 'motion':
      motionBlur(pixels, spec.angle, spec.distance * scale)
      break
    case 'radial':
      radialBlur(pixels, spec.amount, spec.mode)
      break
    case 'smart':
      selectiveBlur(pixels, spec.radius * scale, spec.threshold, true)
      break
    case 'surface':
      selectiveBlur(pixels, spec.radius * scale, spec.threshold, false)
      break
    case 'skin':
      smoothSkin(pixels, spec.blur, spec.smoothness)
      break
    case 'unsharp':
      unsharpMask(pixels, spec.radius * scale, spec.amount)
      break
  }
}
