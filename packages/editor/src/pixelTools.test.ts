import { describe, expect, it } from 'vitest'
import { backgroundEraseMask, fixRedEye, healPatch, resampleStroke, toHex } from './pixelTools'

function image(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([...fill(x, y), 255], (y * width + x) * 4)
    }
  }

  return data
}

describe('toHex', () => {
  it('formats colours as #rrggbb', () => {
    expect(toHex(255, 128, 0)).toBe('#ff8000')
    expect(toHex(0, 0, 9)).toBe('#000009')
  })
})

describe('resampleStroke', () => {
  it('places points at even spacing along the stroke', () => {
    const points = resampleStroke([{ x: 0, y: 0 }, { x: 10, y: 0 }], 2.5)
    expect(points.map((point) => point.x)).toEqual([0, 2.5, 5, 7.5, 10])
  })

  it('keeps a single click as one point', () => {
    expect(resampleStroke([{ x: 4, y: 4 }], 3)).toEqual([{ x: 4, y: 4 }])
    expect(resampleStroke([], 3)).toEqual([])
  })
})

describe('fixRedEye', () => {
  it('removes the excess red from a red pupil and leaves skin alone', () => {
    // Skin everywhere, with a bright red pupil in the middle.
    const data = image(9, 9, (x, y) => (Math.abs(x - 4) <= 1 && Math.abs(y - 4) <= 1 ? [220, 40, 50] : [205, 150, 130]))
    const corrected = fixRedEye(data, 9, 9)
    const pupil = (4 * 9 + 4) * 4
    const skin = (4 * 9 + 1) * 4

    expect(corrected).toBe(9)
    expect([...data.slice(pupil, pupil + 4)]).toEqual([45, 40, 50, 255])
    expect(data[skin + 3]).toBe(0)
  })

  it('from a click, corrects the whole connected red area and nothing separate from it', () => {
    // A 5×5 pupil in the middle and an unrelated red dot in the corner.
    const data = image(15, 15, (x, y) =>
      (Math.abs(x - 7) <= 2 && Math.abs(y - 7) <= 2) || (x === 0 && y === 0) ? [220, 40, 50] : [205, 150, 130],
    )
    const corrected = fixRedEye(data, 15, 15, { x: 7, y: 7, radius: 1 })

    expect(corrected).toBe(25)
    expect(data[(5 * 15 + 5) * 4 + 3]).toBe(255)
    expect(data[3]).toBe(0)
  })

  it('ignores red outside the ellipse', () => {
    const data = image(9, 9, () => [230, 30, 30])
    fixRedEye(data, 9, 9)

    expect(data[3]).toBe(0)
    expect(data[(4 * 9 + 4) * 4 + 3]).toBe(255)
  })
})

describe('backgroundEraseMask', () => {
  it('erases colours close to the one under the brush centre only', () => {
    // Left half green background, right half a red subject.
    const data = image(10, 10, (x) => (x < 5 ? [20, 200, 30] : [200, 20, 30]))
    const mask = backgroundEraseMask(data, 10, 10, [{ x: 4, y: 5 }], 4, 40)

    expect(mask[5 * 10 + 3]).toBe(255)
    expect(mask[5 * 10 + 6]).toBe(0)
    // Beyond the brush radius nothing changes, even though the colour matches.
    expect(mask[0]).toBe(0)
  })

  it('skips stamps over already-transparent pixels', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4)
    expect(backgroundEraseMask(data, 4, 4, [{ x: 2, y: 2 }], 3, 50).some((value) => value > 0)).toBe(false)
  })
})

describe('healPatch', () => {
  it('covers a spot with the surrounding colour', () => {
    const width = 60
    const height = 60
    const spot = (x: number, y: number): boolean => Math.abs(x - 30) <= 2 && Math.abs(y - 30) <= 2
    const data = image(width, height, (x, y) => (spot(x, y) ? [20, 20, 20] : [180, 170, 160]))
    const mask = new Uint8Array(width * height)

    for (let y = 26; y <= 34; y++) {
      for (let x = 26; x <= 34; x++) {
        mask[y * width + x] = 255
      }
    }

    const patch = healPatch(data, width, height, mask, 4)
    const centre = (30 * width + 30) * 4

    expect([...patch.slice(centre, centre + 4)]).toEqual([180, 170, 160, 255])
    expect(patch[3]).toBe(0)
  })

  it('returns a transparent patch for an empty mask', () => {
    const patch = healPatch(image(8, 8, () => [1, 2, 3]), 8, 8, new Uint8Array(64), 2)
    expect(patch.some((value) => value > 0)).toBe(false)
  })
})
