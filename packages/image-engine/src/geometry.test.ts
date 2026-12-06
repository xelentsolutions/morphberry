import { describe, expect, it } from 'vitest'
import { fitSize } from './geometry'

describe('fitSize', () => {
  const original = { width: 4000, height: 3000 }

  it('keeps the aspect ratio from one dimension', () => {
    expect(fitSize(original, { width: 800 })).toEqual({ width: 800, height: 600 })
    expect(fitSize(original, { height: 300 })).toEqual({ width: 400, height: 300 })
  })

  it('uses both dimensions when given', () => {
    expect(fitSize(original, { width: 100, height: 100 })).toEqual({ width: 100, height: 100 })
  })

  it('never returns a zero dimension', () => {
    expect(fitSize({ width: 5000, height: 10 }, { width: 20 })).toEqual({ width: 20, height: 1 })
  })
})
