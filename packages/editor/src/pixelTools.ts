import type { Point } from './geometry'

export function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
}

/** Points placed at regular intervals along a stroke, so brush work is even at any mouse speed. */
export function resampleStroke(points: Point[], spacing: number): Point[] {
  const first = points[0]

  if (!first) {
    return []
  }

  const step = Math.max(0.5, spacing)
  const result: Point[] = [{ ...first }]
  let previous = first
  let carried = 0

  for (const point of points.slice(1)) {
    const length = Math.hypot(point.x - previous.x, point.y - previous.y)
    let travelled = step - carried

    while (travelled <= length) {
      const t = travelled / length
      result.push({ x: previous.x + (point.x - previous.x) * t, y: previous.y + (point.y - previous.y) * t })
      travelled += step
    }

    carried = (carried + length) % step
    previous = point
  }

  return result
}

/**
 * Removes red-eye. Strongly red pixels lose their excess red; every other pixel is made
 * fully transparent, so the result can be laid over the photo as a patch.
 *
 * Without a seed, everything red inside the ellipse that fills the pixels is corrected.
 * With a seed (a click), only the red area touching the clicked spot is corrected, however
 * large it is, so one click fixes a whole pupil. Returns how many pixels were corrected.
 */
export function fixRedEye(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  seed?: { x: number; y: number; radius: number },
): number {
  // Skin is reddish too, but its red rarely exceeds 1.5× the other channels.
  const strengthAt = (index: number): number => {
    const i = index * 4
    const r = data[i]!

    return r > 60 ? Math.min(1, Math.max(0, (r / ((data[i + 1]! + data[i + 2]!) / 2 + 1) - 1.5) / 0.5)) : 0
  }

  const chosen = new Uint8Array(width * height)

  if (seed) {
    const queue: number[] = []
    const visit = (x: number, y: number): void => {
      const index = y * width + x

      if (x >= 0 && y >= 0 && x < width && y < height && chosen[index] === 0 && strengthAt(index) > 0) {
        chosen[index] = 1
        queue.push(index)
      }
    }

    for (let y = Math.floor(seed.y - seed.radius); y <= seed.y + seed.radius; y++) {
      for (let x = Math.floor(seed.x - seed.radius); x <= seed.x + seed.radius; x++) {
        if ((x - seed.x) ** 2 + (y - seed.y) ** 2 <= seed.radius ** 2) {
          visit(x, y)
        }
      }
    }

    for (let next = 0; next < queue.length; next++) {
      const index = queue[next]!
      const x = index % width
      const y = (index - x) / width
      visit(x - 1, y)
      visit(x + 1, y)
      visit(x, y - 1)
      visit(x, y + 1)
    }
  } else {
    const centreX = (width - 1) / 2
    const centreY = (height - 1) / 2
    const radiusX = Math.max(0.5, width / 2)
    const radiusY = Math.max(0.5, height / 2)

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (((x - centreX) / radiusX) ** 2 + ((y - centreY) / radiusY) ** 2 <= 1) {
          chosen[y * width + x] = 1
        }
      }
    }
  }

  let corrected = 0

  for (let index = 0; index < chosen.length; index++) {
    const i = index * 4
    const strength = chosen[index] === 1 ? strengthAt(index) : 0

    if (strength > 0) {
      data[i] = (data[i + 1]! + data[i + 2]!) / 2
      data[i + 3] = Math.round(data[i + 3]! * strength)
      corrected++
    } else {
      data[i + 3] = 0
    }
  }

  return corrected
}

/**
 * Background eraser: at each stamp, takes the colour under the brush centre and marks
 * the pixels inside the brush that are close to that colour. Returns one opacity value
 * per pixel (255 = erase). `tolerance` is a colour distance from 0 to about 440.
 */
export function backgroundEraseMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  stamps: Point[],
  radius: number,
  tolerance: number,
): Uint8Array {
  const mask = new Uint8Array(width * height)
  const soft = tolerance * 1.4 + 1

  for (const stamp of stamps) {
    const centreX = Math.round(stamp.x)
    const centreY = Math.round(stamp.y)

    if (centreX < 0 || centreY < 0 || centreX >= width || centreY >= height) {
      continue
    }

    const centre = (centreY * width + centreX) * 4

    // Already-erased pixels have no colour to match against.
    if (data[centre + 3]! < 8) {
      continue
    }

    const cr = data[centre]!
    const cg = data[centre + 1]!
    const cb = data[centre + 2]!
    const top = Math.max(0, Math.floor(centreY - radius))
    const bottom = Math.min(height - 1, Math.ceil(centreY + radius))
    const left = Math.max(0, Math.floor(centreX - radius))
    const right = Math.min(width - 1, Math.ceil(centreX + radius))

    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        if ((x - centreX) ** 2 + (y - centreY) ** 2 > radius * radius) {
          continue
        }

        const i = (y * width + x) * 4
        const distance = Math.hypot(data[i]! - cr, data[i + 1]! - cg, data[i + 2]! - cb)
        // Full erase within the tolerance, fading out just beyond it for a smoother edge.
        const amount = distance <= tolerance ? 255 : distance < soft ? Math.round((255 * (soft - distance)) / (soft - tolerance)) : 0
        const index = y * width + x

        if (amount > mask[index]!) {
          mask[index] = amount
        }
      }
    }
  }

  return mask
}

/**
 * Spot healing: covers the masked area with pixels copied from the nearby area whose
 * surroundings match best, shifted in tone to blend in. Returns RGBA pixels the same
 * size as the input, transparent outside the mask.
 */
export function healPatch(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  ring: number,
): Uint8ClampedArray {
  const patch = new Uint8ClampedArray(width * height * 4)
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]! > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }

  if (x1 < 0) {
    return patch
  }

  // The band of untouched pixels around the spot tells us what the repair must match.
  const left = Math.max(0, x0 - ring)
  const top = Math.max(0, y0 - ring)
  const right = Math.min(width - 1, x1 + ring)
  const bottom = Math.min(height - 1, y1 + ring)
  const samples: number[] = []

  for (let y = top; y <= bottom; y += 2) {
    for (let x = left; x <= right; x += 2) {
      if (mask[y * width + x] === 0) {
        samples.push(y * width + x)
      }
    }
  }

  if (samples.length === 0) {
    return patch
  }

  const mean = (shift: number): [number, number, number] => {
    const total = [0, 0, 0]

    for (const index of samples) {
      const i = (index + shift) * 4
      total[0]! += data[i]!
      total[1]! += data[i + 1]!
      total[2]! += data[i + 2]!
    }

    return [total[0]! / samples.length, total[1]! / samples.length, total[2]! / samples.length]
  }

  const target = mean(0)
  const boxWidth = right - left + 1
  const boxHeight = bottom - top + 1
  let best: { dx: number; dy: number; score: number } | null = null

  for (const reach of [1, 1.6]) {
    for (const stepX of [-1, 0, 1]) {
      for (const stepY of [-1, 0, 1]) {
        const dx = Math.round(stepX * boxWidth * reach)
        const dy = Math.round(stepY * boxHeight * reach)
        const outside = left + dx < 0 || right + dx >= width || top + dy < 0 || bottom + dy >= height

        if ((stepX === 0 && stepY === 0) || outside) {
          continue
        }

        const shift = dy * width + dx
        let score = 0

        for (const index of samples) {
          const a = index * 4
          const b = (index + shift) * 4
          score += (data[a]! - data[b]!) ** 2 + (data[a + 1]! - data[b + 1]!) ** 2 + (data[a + 2]! - data[b + 2]!) ** 2
        }

        if (!best || score < best.score) {
          best = { dx, dy, score }
        }
      }
    }
  }

  const shift = best ? best.dy * width + best.dx : 0
  const source = best ? mean(shift) : target

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const index = y * width + x
      const amount = mask[index]!

      if (amount === 0) {
        continue
      }

      const o = index * 4
      const s = (index + shift) * 4

      // With no usable nearby area, fall back to the average colour around the spot.
      patch[o] = best ? data[s]! + target[0] - source[0] : target[0]
      patch[o + 1] = best ? data[s + 1]! + target[1] - source[1] : target[1]
      patch[o + 2] = best ? data[s + 2]! + target[2] - source[2] : target[2]
      patch[o + 3] = amount
    }
  }

  return patch
}
