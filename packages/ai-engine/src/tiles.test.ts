import { describe, expect, it } from 'vitest'
import { getRestoreModel, restoreDownloadBytes, restoreFileUrl, restoreModels } from './restoreModels'
import { blendPixels, enlargeAlpha, planTiles, readTile, writeTile } from './tiles'

describe('planTiles', () => {
  it('covers the whole picture exactly once', () => {
    const tiles = planTiles(500, 300, 256, 16)
    const covered = new Uint8Array(500 * 300)

    for (const tile of tiles) {
      for (let y = tile.y; y < tile.y + tile.height; y++) {
        for (let x = tile.x; x < tile.x + tile.width; x++) {
          covered[y * 500 + x]! += 1
        }
      }
    }

    expect(tiles).toHaveLength(6)
    expect(covered.every((count) => count === 1)).toBe(true)
  })

  it('rejects an overlap that leaves nothing to keep', () => {
    expect(() => planTiles(100, 100, 32, 16)).toThrow()
  })
})

describe('tile round trip', () => {
  it('returns the same picture when the model changes nothing', () => {
    const width = 70
    const height = 45
    const rgba = new Uint8ClampedArray(width * height * 4)

    for (let i = 0; i < rgba.length; i++) {
      rgba[i] = (i * 37) % 256
    }

    const output = new Uint8ClampedArray(rgba)
    output.fill(0)

    for (let i = 3; i < output.length; i += 4) {
      output[i] = rgba[i]!
    }

    const buffer = new Float32Array(32 * 32 * 3)

    for (const tile of planTiles(width, height, 32, 4)) {
      readTile(rgba, width, height, tile, 32, 4, buffer)
      writeTile(output, width, tile, 32, 4, buffer)
    }

    expect([...output]).toEqual([...rgba])
  })

  it('repeats edge pixels beyond the picture', () => {
    // A 2×1 picture: one red pixel, one blue pixel.
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
    const buffer = new Float32Array(8 * 8 * 3)
    readTile(rgba, 2, 1, { x: 0, y: 0, width: 2, height: 1 }, 8, 2, buffer)

    // Left of the picture repeats red; right of it repeats blue.
    expect(buffer[0]).toBe(1)
    expect(buffer[64 * 2 + 7]).toBe(1)
    expect(buffer[7]).toBe(0)
  })
})

describe('writeTile with an enlarging model', () => {
  it('averages each block back down to one pixel', () => {
    // A 2×2 tile with no overlap, enlarged 2×: every output block holds four values.
    const result = new Float32Array(4 * 4 * 3)
    // Red plane: the top-left block averages to 0.5, the rest stay 0.
    result.set([1, 0, 0, 0, 1, 0, 0, 0], 0)
    const rgba = new Uint8ClampedArray(2 * 2 * 4)
    writeTile(rgba, 2, { x: 0, y: 0, width: 2, height: 2 }, 2, 0, result, 2)

    expect(rgba[0]).toBe(128)
    expect(rgba[4]).toBe(0)
    expect(rgba[8]).toBe(0)
  })
})

describe('writeTile keeping the enlargement', () => {
  it('writes every model pixel when the destination is as large as the model output', () => {
    // A 1×1 tile enlarged 2×: four distinct red values.
    const result = new Float32Array(2 * 2 * 3)
    result.set([0, 0.2, 0.4, 1], 0)
    const rgba = new Uint8ClampedArray(2 * 2 * 4)
    writeTile(rgba, 2, { x: 0, y: 0, width: 1, height: 1 }, 1, 0, result, 2, 2)

    expect([rgba[0], rgba[4], rgba[8], rgba[12]]).toEqual([0, 51, 102, 255])
  })

  it('averages 2×2 blocks when a 4× model fills a 2× destination', () => {
    const result = new Float32Array(4 * 4 * 3)
    // Top-left 2×2 block of the red plane is all 1; everything else is 0.
    result.set([1, 1, 0, 0, 1, 1, 0, 0], 0)
    const rgba = new Uint8ClampedArray(2 * 2 * 4)
    writeTile(rgba, 2, { x: 0, y: 0, width: 1, height: 1 }, 1, 0, result, 4, 2)

    expect([rgba[0], rgba[4], rgba[8], rgba[12]]).toEqual([255, 0, 0, 0])
  })

  it('places a second tile after the first in the enlarged picture', () => {
    const result = new Float32Array(2 * 2 * 3).fill(1)
    const rgba = new Uint8ClampedArray(4 * 2 * 4)
    writeTile(rgba, 4, { x: 1, y: 0, width: 1, height: 1 }, 1, 0, result, 2, 2)

    // The tile at source x = 1 lands at destination x = 2 and 3, leaving 0 and 1 untouched.
    expect([rgba[0], rgba[4], rgba[8], rgba[12]]).toEqual([0, 0, 255, 255])
  })
})

describe('enlargeAlpha', () => {
  it('repeats each opacity value', () => {
    const source = new Uint8ClampedArray([0, 0, 0, 10, 0, 0, 0, 200])
    const target = new Uint8ClampedArray(4 * 2 * 4)
    enlargeAlpha(source, 2, 1, target, 2)

    expect([target[3], target[7], target[11], target[15]]).toEqual([10, 10, 200, 200])
    expect(target[16 + 3]).toBe(10)
  })
})

describe('blendPixels', () => {
  it('mixes by the given amount and keeps alpha', () => {
    const original = new Uint8ClampedArray([100, 100, 100, 200])
    const processed = new Uint8ClampedArray([200, 0, 100, 255])

    expect([...blendPixels(original, processed, 0.5)]).toEqual([150, 50, 100, 200])
    expect([...blendPixels(original, processed, 0)]).toEqual([100, 100, 100, 200])
    expect([...blendPixels(original, processed, 3)]).toEqual([200, 0, 100, 200])
  })
})

describe('restore models', () => {
  it('have checksums and tiles that suit them', () => {
    for (const model of restoreModels) {
      expect(model.file.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(model.tile % 8).toBe(0)
      expect(model.overlap * 2).toBeLessThan(model.tile)
    }
  })

  it('builds file URLs and totals the download', () => {
    const denoise = getRestoreModel('denoise')

    expect(restoreFileUrl('/models/', denoise, denoise.file.path)).toBe(
      '/models/Heliosoph/scunet-onnx/resolve/main/scunet_color_real_psnr.onnx',
    )
    expect(restoreDownloadBytes(denoise)).toBe(3798678 + 73138176)
  })
})
