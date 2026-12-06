export interface Tile {
  /** Top-left corner, in picture pixels, of the part of the tile that is kept. */
  x: number
  y: number
  /** Size of the kept part. Smaller than the step on the right and bottom edges. */
  width: number
  height: number
}

/** Splits a picture into the regions each tile is responsible for. */
export function planTiles(width: number, height: number, tile: number, overlap: number): Tile[] {
  const step = tile - overlap * 2

  if (step <= 0) {
    throw new Error('The overlap must be less than half the tile size.')
  }

  const tiles: Tile[] = []

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      tiles.push({ x, y, width: Math.min(step, width - x), height: Math.min(step, height - y) })
    }
  }

  return tiles
}

/**
 * Reads one full-size tile (including its overlap border) from RGBA bytes into planar
 * RGB floats from 0 to 1. Where the tile reaches past the picture, the edge pixels are
 * repeated, which gives the model something sensible to look at.
 */
export function readTile(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  kept: Tile,
  tile: number,
  overlap: number,
  target: Float32Array,
): void {
  const plane = tile * tile

  for (let ty = 0; ty < tile; ty++) {
    const sy = Math.min(height - 1, Math.max(0, kept.y - overlap + ty))

    for (let tx = 0; tx < tile; tx++) {
      const sx = Math.min(width - 1, Math.max(0, kept.x - overlap + tx))
      const source = (sy * width + sx) * 4
      const index = ty * tile + tx
      target[index] = rgba[source]! / 255
      target[plane + index] = rgba[source + 1]! / 255
      target[plane * 2 + index] = rgba[source + 2]! / 255
    }
  }
}

/**
 * Writes the kept part of a processed tile back into RGBA bytes. Alpha is left as it was.
 *
 * `scale` is how many times larger the model's output is than its input. `outScale` is
 * how many times larger the destination picture is than the source: 1 shrinks the result
 * back to the original size, and a larger value keeps some or all of the enlargement.
 * Each destination pixel is the average of the block of model pixels it covers.
 */
export function writeTile(
  rgba: Uint8ClampedArray,
  width: number,
  kept: Tile,
  tile: number,
  overlap: number,
  result: ArrayLike<number>,
  scale = 1,
  outScale = 1,
): void {
  const side = tile * scale
  const plane = side * side
  // Model pixels per destination pixel, along each axis.
  const block = scale / outScale
  const samples = block * block

  for (let y = 0; y < kept.height * outScale; y++) {
    for (let x = 0; x < kept.width * outScale; x++) {
      let r = 0
      let g = 0
      let b = 0

      for (let dy = 0; dy < block; dy++) {
        const row = (overlap * scale + y * block + dy) * side + overlap * scale + x * block

        for (let dx = 0; dx < block; dx++) {
          r += result[row + dx]!
          g += result[plane + row + dx]!
          b += result[plane * 2 + row + dx]!
        }
      }

      const target = ((kept.y * outScale + y) * width + kept.x * outScale + x) * 4
      rgba[target] = (r / samples) * 255
      rgba[target + 1] = (g / samples) * 255
      rgba[target + 2] = (b / samples) * 255
    }
  }
}

/** Copies opacity from a picture into one `outScale` times larger, repeating each value. */
export function enlargeAlpha(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  target: Uint8ClampedArray,
  outScale: number,
): void {
  const targetWidth = width * outScale

  for (let y = 0; y < height * outScale; y++) {
    const sourceRow = Math.floor(y / outScale) * width

    for (let x = 0; x < targetWidth; x++) {
      target[(y * targetWidth + x) * 4 + 3] = source[(sourceRow + Math.floor(x / outScale)) * 4 + 3]!
    }
  }
}

/** Mixes the original and processed pixels in place: 0 keeps the original, 1 the processed. */
export function blendPixels(
  original: Uint8ClampedArray,
  processed: Uint8ClampedArray,
  amount: number,
): Uint8ClampedArray<ArrayBuffer> {
  const strength = Math.min(1, Math.max(0, amount))
  const output = new Uint8ClampedArray(original.length)

  for (let i = 0; i < original.length; i += 4) {
    output[i] = original[i]! + (processed[i]! - original[i]!) * strength
    output[i + 1] = original[i + 1]! + (processed[i + 1]! - original[i + 1]!) * strength
    output[i + 2] = original[i + 2]! + (processed[i + 2]! - original[i + 2]!) * strength
    output[i + 3] = original[i + 3]!
  }

  return output
}
