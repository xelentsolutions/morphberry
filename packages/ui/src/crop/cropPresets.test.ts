import { describe, expect, it } from 'vitest'
import { cropPresets, ratioFor } from './cropPresets'

describe('crop presets', () => {
  it('have unique keys', () => {
    const keys = cropPresets.map((preset) => preset.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('resolve to a width ÷ height ratio', () => {
    expect(ratioFor('free', 1.5)).toBeNull()
    expect(ratioFor('original', 1.5)).toBe(1.5)
    expect(ratioFor('16:9', 1.5)).toBeCloseTo(1.7778, 3)
    expect(ratioFor('9:16', 1.5)).toBeCloseTo(0.5625, 4)
    expect(ratioFor('x-cover', 1.5)).toBe(3)
    expect(ratioFor('unknown', 1.5)).toBeNull()
  })
})
