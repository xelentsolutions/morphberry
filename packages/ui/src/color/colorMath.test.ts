import { describe, expect, it } from 'vitest'
import { colorGrid, formatHex, hexToRgb, hsvToRgb, parseHex, rgbToHex, rgbToHsv } from './colorMath'

describe('hex conversion', () => {
  it('converts between hex and RGB', () => {
    expect(hexToRgb('#ff8000')).toEqual({ r: 255, g: 128, b: 0 })
    expect(rgbToHex({ r: 255, g: 128, b: 0 })).toBe('#ff8000')
    expect(rgbToHex({ r: 300, g: -4, b: 12.6 })).toBe('#ff000d')
  })

  it('parses what people type', () => {
    expect(parseHex('F80')).toEqual({ hex: '#ff8800', opacity: null })
    expect(parseHex(' #C13030 ')).toEqual({ hex: '#c13030', opacity: null })
    expect(parseHex('#C13030DB')).toEqual({ hex: '#c13030', opacity: 86 })
    expect(parseHex('#12')).toBeNull()
    expect(parseHex('zzzzzz')).toBeNull()
  })

  it('formats with and without opacity', () => {
    expect(formatHex('#c13030')).toBe('#C13030')
    expect(formatHex('#c13030', 86)).toBe('#C13030DB')
    expect(formatHex('#000000', 100)).toBe('#000000FF')
  })
})

describe('HSV conversion', () => {
  it('converts primary colours', () => {
    expect(rgbToHsv({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 1, v: 1 })
    expect(rgbToHsv({ r: 0, g: 0, b: 255 })).toEqual({ h: 240, s: 1, v: 1 })
    expect(rgbToHsv({ r: 0, g: 0, b: 0 })).toEqual({ h: 0, s: 0, v: 0 })
    expect(hsvToRgb({ h: 120, s: 1, v: 1 })).toEqual({ r: 0, g: 255, b: 0 })
    expect(hsvToRgb({ h: 360, s: 1, v: 1 })).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('round-trips arbitrary colours', () => {
    for (const hex of ['#c13030', '#2f9e44', '#1c3faa', '#e9c9a8', '#7f7f7f']) {
      expect(rgbToHex(hsvToRgb(rgbToHsv(hexToRgb(hex))))).toBe(hex)
    }
  })
})

describe('colorGrid', () => {
  it('has twelve hue rows and a grey row, twelve colours each', () => {
    const grid = colorGrid()

    expect(grid).toHaveLength(13)
    expect(grid.every((row) => row.length === 12)).toBe(true)
    expect(grid[12]![0]).toBe('#000000')
    expect(grid[12]![11]).toBe('#ffffff')
  })

  it('runs from dark to pale within a hue row', () => {
    const row = colorGrid()[0]!
    const brightness = (hex: string): number => Object.values(hexToRgb(hex)).reduce((sum, value) => sum + value, 0)

    expect(brightness(row[0]!)).toBeLessThan(brightness(row[6]!))
    expect(brightness(row[6]!)).toBeLessThan(brightness(row[11]!))
  })
})
