import { describe, expect, it } from 'vitest'
import { alphaBounds, edgePixels } from './maskMath'

function mask(width: number, height: number, selected: [number, number][]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  selected.forEach(([x, y]) => (data[(y * width + x) * 4 + 3] = 255))

  return data
}

function block(width: number, height: number, x0: number, y0: number, x1: number, y1: number): Uint8ClampedArray {
  const cells: [number, number][] = []

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      cells.push([x, y])
    }
  }

  return mask(width, height, cells)
}

describe('alphaBounds', () => {
  it('returns null for an empty mask', () => {
    expect(alphaBounds(mask(4, 4, []), 4, 4)).toBeNull()
  })

  it('finds the box around the selected pixels', () => {
    expect(alphaBounds(mask(8, 6, [[2, 1], [5, 4]]), 8, 6)).toEqual({ x: 2, y: 1, width: 4, height: 4 })
  })
})

describe('edgePixels', () => {
  it('returns only the border of a filled block', () => {
    const edges = [...edgePixels(block(7, 7, 1, 1, 5, 5), 7, 7)]

    // A 5×5 block has 16 border pixels; the 3×3 interior is not part of the outline.
    expect(edges).toHaveLength(16)
    expect(edges).toContain(1 * 7 + 1)
    expect(edges).not.toContain(3 * 7 + 3)
  })

  it('treats the image edge as a border', () => {
    const edges = [...edgePixels(block(3, 3, 0, 0, 2, 2), 3, 3)]

    expect(edges).toHaveLength(8)
    expect(edges).not.toContain(4)
  })
})
