import { describe, expect, it } from 'vitest'
import { coverScale, orientedSize } from './orientation'

describe('orientedSize', () => {
  it('swaps width and height on odd quarter turns', () => {
    expect(orientedSize(400, 300, 0)).toEqual({ width: 400, height: 300 })
    expect(orientedSize(400, 300, 1)).toEqual({ width: 300, height: 400 })
    expect(orientedSize(400, 300, 2)).toEqual({ width: 400, height: 300 })
    expect(orientedSize(400, 300, 3)).toEqual({ width: 300, height: 400 })
    expect(orientedSize(400, 300, -1)).toEqual({ width: 300, height: 400 })
  })
})

describe('coverScale', () => {
  it('needs no enlargement when the picture is level', () => {
    expect(coverScale(400, 300, 0)).toBe(1)
  })

  it('grows with the angle, the same in both directions', () => {
    const small = coverScale(400, 300, 5)
    const large = coverScale(400, 300, 20)

    expect(small).toBeGreaterThan(1)
    expect(large).toBeGreaterThan(small)
    expect(coverScale(400, 300, -20)).toBeCloseTo(large, 10)
  })

  it('a square turned 45° must grow by the square root of two', () => {
    expect(coverScale(100, 100, 45)).toBeCloseTo(Math.SQRT2, 10)
  })

  it('covers the frame: every frame corner maps back inside the picture', () => {
    const width = 400
    const height = 300
    const degrees = 17
    const scale = coverScale(width, height, degrees)
    const radians = (degrees * Math.PI) / 180

    for (const [cornerX, cornerY] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      // Undo the rotation and enlargement to find which picture point lands on this corner.
      const x = (cornerX * width) / 2
      const y = (cornerY * height) / 2
      const pictureX = (x * Math.cos(-radians) - y * Math.sin(-radians)) / scale
      const pictureY = (x * Math.sin(-radians) + y * Math.cos(-radians)) / scale

      expect(Math.abs(pictureX)).toBeLessThanOrEqual(width / 2 + 1e-9)
      expect(Math.abs(pictureY)).toBeLessThanOrEqual(height / 2 + 1e-9)
    }
  })
})
