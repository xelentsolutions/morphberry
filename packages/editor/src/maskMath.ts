export interface PixelBox {
  x: number
  y: number
  width: number
  height: number
}

const solid = 128

/** Smallest box containing every pixel with any opacity, or null when the mask is empty. */
export function alphaBounds(rgba: Uint8ClampedArray, width: number, height: number): PixelBox | null {
  let left = width
  let top = height
  let right = -1
  let bottom = -1

  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3

    for (let x = 0; x < width; x++) {
      if (rgba[row + x * 4]! > 0) {
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        if (y > bottom) bottom = y
      }
    }
  }

  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/**
 * Indexes of the pixels on the border of the selected area: selected pixels that touch
 * an unselected pixel or the edge of the image. Used to draw the moving outline.
 */
export function edgePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  /** When false, pixels beyond the picture count as selected, so no outline is drawn along its border. */
  borderIsEdge = true,
): Uint32Array {
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height ? rgba[(y * width + x) * 4 + 3]! >= solid : !borderIsEdge
  const edges: number[] = []

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))) {
        edges.push(y * width + x)
      }
    }
  }

  return Uint32Array.from(edges)
}
