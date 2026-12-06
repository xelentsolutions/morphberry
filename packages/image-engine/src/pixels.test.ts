import { describe, expect, it } from 'vitest'
import { centeredRect, clampRect } from './geometry'
import { adjustPixels, boxBlur } from './pixels'

function solid(width: number, height: number, rgba: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)

  for (let i = 0; i < data.length; i += 4) {
    data.set(rgba, i)
  }

  return data
}

describe('adjustPixels', () => {
  it('leaves pixels unchanged at zero', () => {
    const data = solid(2, 2, [10, 120, 240, 200])
    adjustPixels(data, { brightness: 0, contrast: 0, saturation: 0 })
    expect([...data.slice(0, 4)]).toEqual([10, 120, 240, 200])
  })

  it('removes colour at minimum saturation and keeps alpha', () => {
    const data = solid(1, 1, [200, 50, 20, 77])
    adjustPixels(data, { brightness: 0, contrast: 0, saturation: -100 })
    expect(data[0]).toBe(data[1])
    expect(data[1]).toBe(data[2])
    expect(data[3]).toBe(77)
  })

  it('brightens and raises contrast', () => {
    const bright = solid(1, 1, [100, 100, 100, 255])
    adjustPixels(bright, { brightness: 50, contrast: 0, saturation: 0 })
    expect(bright[0]).toBeGreaterThan(100)

    const contrast = solid(1, 1, [200, 60, 128, 255])
    adjustPixels(contrast, { brightness: 0, contrast: 50, saturation: 0 })
    expect(contrast[0]).toBeGreaterThan(200)
    expect(contrast[1]).toBeLessThan(60)
    expect(contrast[2]).toBe(128)
  })
})

describe('boxBlur', () => {
  it('keeps a uniform image uniform', () => {
    const data = solid(8, 8, [40, 80, 120, 255])
    boxBlur(data, 8, 8, 2)
    expect([...data.slice(0, 4)]).toEqual([40, 80, 120, 255])
    expect([...data.slice(-4)]).toEqual([40, 80, 120, 255])
  })

  it('spreads a bright pixel into its neighbours', () => {
    const data = solid(9, 9, [0, 0, 0, 255])
    const centre = (4 * 9 + 4) * 4
    data.set([255, 255, 255, 255], centre)
    boxBlur(data, 9, 9, 1)

    expect(data[centre]).toBeLessThan(255)
    expect(data[centre + 4]).toBeGreaterThan(0)
    expect(data[centre - 9 * 4]).toBeGreaterThan(0)
  })

  it('only changes pixels inside the region', () => {
    const data = new Uint8ClampedArray(10 * 10 * 4)

    for (let i = 0; i < data.length; i += 4) {
      const value = (i / 4) % 2 === 0 ? 255 : 0
      data.set([value, value, value, 255], i)
    }

    const before = data.slice()
    boxBlur(data, 10, 10, 2, { x: 0, y: 0, width: 5, height: 5 })

    const inside = (2 * 10 + 2) * 4
    const outside = (7 * 10 + 7) * 4
    expect(data[inside]).not.toBe(before[inside])
    expect(data[outside]).toBe(before[outside])
    expect(data[(2 * 10 + 6) * 4]).toBe(before[(2 * 10 + 6) * 4])
  })

  it('does not darken edges next to transparent pixels', () => {
    const data = solid(6, 1, [255, 0, 0, 255])
    data.set([0, 0, 0, 0], 0)
    data.set([0, 0, 0, 0], 4)
    boxBlur(data, 6, 1, 1)

    expect(data[8]).toBe(255)
    expect(data[8 + 3]).toBeLessThan(255)
  })
})

describe('rect helpers', () => {
  it('clamps rectangles inside bounds', () => {
    expect(clampRect({ x: -5, y: 90, width: 500, height: 50 }, { width: 100, height: 100 })).toEqual({
      x: 0,
      y: 90,
      width: 100,
      height: 10,
    })
  })

  it('centres a rectangle with a fixed aspect ratio', () => {
    expect(centeredRect({ width: 400, height: 200 }, 1)).toEqual({ x: 100, y: 0, width: 200, height: 200 })
    expect(centeredRect({ width: 400, height: 200 }, null, 0.5)).toEqual({ x: 100, y: 50, width: 200, height: 100 })
  })
})
