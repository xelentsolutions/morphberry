import { describe, expect, it } from 'vitest'
import { blendFor, describePlan, planPsd, type PsdNode } from './psdPlan'

const pixels = (name: string, extra: Partial<PsdNode> = {}): PsdNode => ({ name, canvas: {}, ...extra })

describe('planPsd', () => {
  it('keeps plain layers separate, in order', () => {
    const { steps, counts } = planPsd([pixels('Background'), pixels('Photo'), pixels('Logo')])

    expect(steps.map((step) => [step.kind, step.node.name])).toEqual([
      ['layer', 'Background'],
      ['layer', 'Photo'],
      ['layer', 'Logo'],
    ])
    expect(describePlan(counts)).toEqual([])
  })

  it('merges a group into one layer and counts what is inside it', () => {
    const group: PsdNode = {
      name: 'Header',
      children: [pixels('Bar'), pixels('Title', { text: {} }), { name: 'Curves', adjustment: {} }],
    }
    const { steps, counts } = planPsd([pixels('Background'), group])

    expect(steps.map((step) => [step.kind, step.node.name])).toEqual([
      ['layer', 'Background'],
      ['group', 'Header'],
    ])
    expect(counts.mergedGroups).toBe(1)
    expect(counts.flattenedText).toBe(1)
    expect(counts.skippedAdjustments).toBe(1)
  })

  it('merges clipped layers into the layer below them', () => {
    const { steps, counts } = planPsd([
      pixels('Shape'),
      pixels('Texture', { clipping: true }),
      pixels('Shine', { clipping: true }),
      pixels('Top'),
    ])

    expect(steps).toHaveLength(2)
    expect(steps[0]!.clipped.map((node) => node.name)).toEqual(['Texture', 'Shine'])
    expect(steps[1]!.clipped).toEqual([])
    expect(counts.mergedClipped).toBe(2)
  })

  it('leaves out adjustment layers and layers with no pixels', () => {
    const { steps, counts } = planPsd([pixels('Photo'), { name: 'Levels', adjustment: {} }, { name: 'Empty' }])

    expect(steps.map((step) => step.node.name)).toEqual(['Photo'])
    expect(counts.skippedAdjustments).toBe(1)
  })

  it('counts masks, effects and unsupported blend modes', () => {
    const { counts } = planPsd([
      pixels('Masked', { mask: { canvas: {} } }),
      pixels('Mask off', { mask: { canvas: {}, disabled: true } }),
      pixels('Glow', { effects: {} }),
      pixels('Odd', { blendMode: 'vivid light' }),
    ])

    expect(counts.appliedMasks).toBe(1)
    expect(counts.ignoredEffects).toBe(1)
    expect(counts.unsupportedBlends).toBe(1)
  })
})

describe('describePlan', () => {
  it('explains what was simplified in plain words', () => {
    const { counts } = planPsd([
      pixels('Photo'),
      { name: 'Group', children: [pixels('A')] },
      { name: 'Levels', adjustment: {} },
      pixels('Caption', { text: {} }),
    ])

    expect(describePlan(counts)).toEqual([
      '1 group was merged into a single layer.',
      '1 text layer was turned into pixels and cannot be edited as text.',
      '1 adjustment layer was left out, so colours may differ from Photoshop.',
    ])
  })
})

describe('blendFor', () => {
  it('maps Photoshop blend modes to the browser equivalents', () => {
    expect(blendFor('multiply')).toEqual({ blend: 'multiply', supported: true })
    expect(blendFor('color dodge')).toEqual({ blend: 'color-dodge', supported: true })
    expect(blendFor(undefined)).toEqual({ blend: 'source-over', supported: true })
    expect(blendFor('pass through')).toEqual({ blend: 'source-over', supported: true })
    expect(blendFor('hard mix')).toEqual({ blend: 'source-over', supported: false })
  })
})
