import { describe, expect, it } from 'vitest'
import { applyFilter, kernelRows, skinLikeness, type FilterSpec, type Pixels } from './filters'

function picture(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([...fill(x, y), 255], (y * width + x) * 4)
    }
  }

  return { data, width, height }
}

const at = (pixels: Pixels, x: number, y: number): number[] => [...pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4)]

const everyBlur: FilterSpec[] = [
  { kind: 'average' },
  { kind: 'blur' },
  { kind: 'blur-more' },
  { kind: 'box', radius: 3 },
  { kind: 'gaussian', radius: 3 },
  { kind: 'lens', radius: 3 },
  { kind: 'shape', radius: 3, shape: 'diamond' },
  { kind: 'shape', radius: 3, shape: 'triangle' },
  { kind: 'shape', radius: 3, shape: 'hexagon' },
  { kind: 'motion', angle: 30, distance: 6 },
  { kind: 'radial', amount: 50, mode: 'spin' },
  { kind: 'radial', amount: 50, mode: 'zoom' },
  { kind: 'smart', radius: 3, threshold: 20 },
  { kind: 'surface', radius: 3, threshold: 20 },
  { kind: 'skin', blur: 50, smoothness: 0 },
  { kind: 'unsharp', radius: 2, amount: 100 },
]

describe('applyFilter', () => {
  it.each(everyBlur)('leaves a flat colour unchanged: $kind', (spec) => {
    const pixels = picture(16, 12, () => [120, 90, 60])
    applyFilter(pixels, spec)

    expect(at(pixels, 0, 0)).toEqual([120, 90, 60, 255])
    expect(at(pixels, 8, 6)).toEqual([120, 90, 60, 255])
    expect(at(pixels, 15, 11)).toEqual([120, 90, 60, 255])
  })

  it('average fills the picture with its mean colour', () => {
    const pixels = picture(4, 1, (x) => (x < 2 ? [0, 0, 0] : [200, 100, 50]))
    applyFilter(pixels, { kind: 'average' })

    expect(at(pixels, 0, 0)).toEqual([100, 50, 25, 255])
    expect(at(pixels, 3, 0)).toEqual([100, 50, 25, 255])
  })

  it('motion blur smears along its angle only', () => {
    // A single bright column on black.
    const pixels = picture(21, 21, (x) => (x === 10 ? [255, 255, 255] : [0, 0, 0]))
    applyFilter(pixels, { kind: 'motion', angle: 0, distance: 8 })

    // Horizontal smear: neighbours to the side brighten, and every row looks the same.
    expect(at(pixels, 8, 10)[0]).toBeGreaterThan(0)
    expect(at(pixels, 10, 10)[0]).toBeLessThan(255)
    expect(at(pixels, 8, 3)).toEqual(at(pixels, 8, 17))
    expect(at(pixels, 2, 10)[0]).toBe(0)
  })

  it('lens blur spreads a point into a disc', () => {
    const pixels = picture(21, 21, (x, y) => (x === 10 && y === 10 ? [255, 255, 255] : [0, 0, 0]))
    applyFilter(pixels, { kind: 'lens', radius: 4 })

    expect(at(pixels, 13, 10)[0]).toBeGreaterThan(0)
    expect(at(pixels, 10, 13)[0]).toBeGreaterThan(0)
    // The corner of the surrounding square lies outside the disc.
    expect(at(pixels, 14, 14)[0]).toBe(0)
  })

  it('smart blur smooths gentle noise but keeps a hard edge', () => {
    const pixels = picture(40, 10, (x, y) => {
      const base = x < 20 ? 60 : 200
      const noise = (x + y) % 2 === 0 ? 4 : -4

      return [base + noise, base + noise, base + noise]
    })
    applyFilter(pixels, { kind: 'smart', radius: 3, threshold: 15 })

    // Far from the edge the checker noise is gone.
    expect(Math.abs(at(pixels, 5, 5)[0]! - at(pixels, 6, 5)[0]!)).toBeLessThanOrEqual(1)
    // Right at the edge the two sides stay far apart.
    expect(at(pixels, 20, 5)[0]! - at(pixels, 19, 5)[0]!).toBeGreaterThan(100)
  })

  it('unsharp mask increases the contrast across an edge', () => {
    const pixels = picture(20, 4, (x) => (x < 10 ? [100, 100, 100] : [150, 150, 150]))
    applyFilter(pixels, { kind: 'unsharp', radius: 2, amount: 150 })

    // Just either side of the edge the dark side gets darker and the light side lighter.
    expect(at(pixels, 9, 2)[0]).toBeLessThan(100)
    expect(at(pixels, 10, 2)[0]).toBeGreaterThan(150)
    // Far from the edge nothing changes.
    expect(at(pixels, 2, 2)[0]).toBe(100)
  })

  it('a smaller scale blurs less, for previews', () => {
    const make = (): Pixels => picture(31, 1, (x) => (x === 15 ? [255, 255, 255] : [0, 0, 0]))
    const full = make()
    const preview = make()
    applyFilter(full, { kind: 'gaussian', radius: 8 })
    applyFilter(preview, { kind: 'gaussian', radius: 8 }, 0.25)

    expect(at(preview, 15, 0)[0]).toBeGreaterThan(at(full, 15, 0)[0]!)
  })
})

describe('skin smoothing', () => {
  it('recognises skin tones of different shades and rejects other colours', () => {
    expect(skinLikeness(233, 201, 168)).toBeGreaterThan(0.8)
    expect(skinLikeness(141, 85, 60)).toBeGreaterThan(0.8)
    expect(skinLikeness(30, 60, 200)).toBe(0)
    expect(skinLikeness(40, 160, 60)).toBe(0)
    expect(skinLikeness(255, 255, 255)).toBeLessThan(0.2)
  })

  it('smooths blemish-like speckle on skin and leaves a blue area alone', () => {
    const speckle = (x: number, y: number): number => ((x * 7 + y * 13) % 5 === 0 ? -14 : 0)
    const pixels = picture(60, 30, (x, y) =>
      x < 30 ? [215 + speckle(x, y), 170 + speckle(x, y), 140 + speckle(x, y)] : [30 + speckle(x, y), 60, 200],
    )
    const before = new Uint8ClampedArray(pixels.data)
    applyFilter(pixels, { kind: 'skin', blur: 60, smoothness: 50 })

    const spread = (data: Uint8ClampedArray, x0: number): number => {
      let low = 255
      let high = 0

      for (let y = 8; y < 22; y++) {
        for (let x = x0; x < x0 + 12; x++) {
          const value = data[(y * 60 + x) * 4]!
          low = Math.min(low, value)
          high = Math.max(high, value)
        }
      }

      return high - low
    }

    expect(spread(pixels.data, 6)).toBeLessThan(spread(before, 6) / 2)
    expect(spread(pixels.data, 44)).toBe(spread(before, 44))
  })
})

describe('kernelRows', () => {
  it('describes each shape row by row', () => {
    expect(kernelRows('disc', 2)).toEqual([0, 2, 2, 2, 0])
    expect(kernelRows('diamond', 2)).toEqual([0, 1, 2, 1, 0])
    expect(kernelRows('triangle', 2)).toEqual([0, 1, 1, 2, 2])
    expect(kernelRows('disc', 0)).toEqual([0])
  })
})
