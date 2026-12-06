/**
 * Deciding how the layers of a Photoshop file become layers in the editor. This part
 * only looks at the structure of the file, not its pixels, so it can be tested directly.
 */

/** The parts of a Photoshop layer that the plan needs. */
export interface PsdNode {
  name?: string
  hidden?: boolean
  /** 0 to 1. */
  opacity?: number
  blendMode?: string
  /** True when the layer is clipped to the layer below it. */
  clipping?: boolean
  children?: PsdNode[]
  canvas?: unknown
  mask?: { canvas?: unknown; disabled?: boolean }
  adjustment?: unknown
  effects?: unknown
  text?: unknown
  placedLayer?: unknown
}

/** One layer to create in the editor, made from one or more Photoshop layers. */
export type PlanStep<T extends PsdNode> =
  /** A layer of pixels, with any layers clipped to it merged in. */
  | { kind: 'layer'; node: T; clipped: T[] }
  /** A whole group, merged into a single layer. */
  | { kind: 'group'; node: T; clipped: T[] }

export interface PlanCounts {
  mergedGroups: number
  mergedClipped: number
  appliedMasks: number
  skippedAdjustments: number
  ignoredEffects: number
  flattenedText: number
  flattenedSmartObjects: number
  unsupportedBlends: number
}

/** Photoshop blend modes the browser can reproduce, and the name the browser uses for each. */
const blendModes: Record<string, GlobalCompositeOperation> = {
  normal: 'source-over',
  'pass through': 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color dodge': 'color-dodge',
  'color burn': 'color-burn',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
  'linear dodge': 'lighter',
}

export function blendFor(mode: string | undefined): { blend: GlobalCompositeOperation; supported: boolean } {
  const blend = blendModes[mode ?? 'normal']

  return blend ? { blend, supported: true } : { blend: 'source-over', supported: false }
}

function isGroup(node: PsdNode): boolean {
  return Array.isArray(node.children)
}

function countInside<T extends PsdNode>(nodes: T[], counts: PlanCounts): void {
  for (const node of nodes) {
    tally(node, counts)

    if (node.children) {
      countInside(node.children, counts)
    }
  }
}

/** Records what will be simplified about one layer. */
function tally(node: PsdNode, counts: PlanCounts): void {
  if (node.adjustment) {
    counts.skippedAdjustments++

    return
  }

  if (node.mask?.canvas && !node.mask.disabled) {
    counts.appliedMasks++
  }

  if (node.effects) {
    counts.ignoredEffects++
  }

  if (node.text) {
    counts.flattenedText++
  }

  if (node.placedLayer) {
    counts.flattenedSmartObjects++
  }

  if (!blendFor(node.blendMode).supported) {
    counts.unsupportedBlends++
  }
}

/**
 * Turns a list of Photoshop layers (bottom first) into the layers to create.
 *
 * Plain layers stay separate. Anything the editor cannot keep as it is gets combined:
 * a group becomes one layer, a layer mask is applied to its layer, and layers clipped
 * to another layer are merged into it. Adjustment layers have no pixels and are left out.
 */
export function planPsd<T extends PsdNode>(nodes: T[]): { steps: PlanStep<T>[]; counts: PlanCounts } {
  const counts: PlanCounts = {
    mergedGroups: 0,
    mergedClipped: 0,
    appliedMasks: 0,
    skippedAdjustments: 0,
    ignoredEffects: 0,
    flattenedText: 0,
    flattenedSmartObjects: 0,
    unsupportedBlends: 0,
  }
  const steps: PlanStep<T>[] = []

  for (const node of nodes) {
    tally(node, counts)

    if (node.adjustment) {
      continue
    }

    const previous = steps[steps.length - 1]

    // A clipped layer belongs to the nearest unclipped layer beneath it.
    if (node.clipping && previous) {
      previous.clipped.push(node)
      counts.mergedClipped++

      if (node.children) {
        countInside(node.children as T[], counts)
      }

      continue
    }

    if (isGroup(node)) {
      counts.mergedGroups++
      countInside(node.children as T[], counts)
      steps.push({ kind: 'group', node, clipped: [] })
    } else if (node.canvas) {
      steps.push({ kind: 'layer', node, clipped: [] })
    }
  }

  return { steps, counts }
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** Plain-language notes about what was simplified, for showing after a file is opened. */
export function describePlan(counts: PlanCounts): string[] {
  const notes: string[] = []

  if (counts.mergedGroups > 0) {
    notes.push(`${plural(counts.mergedGroups, 'group was', 'groups were')} merged into ${counts.mergedGroups === 1 ? 'a single layer' : 'single layers'}.`)
  }

  if (counts.mergedClipped > 0) {
    notes.push(`${plural(counts.mergedClipped, 'clipped layer was', 'clipped layers were')} merged into the layer below.`)
  }

  if (counts.appliedMasks > 0) {
    notes.push(`${plural(counts.appliedMasks, 'layer mask was', 'layer masks were')} applied to the pixels.`)
  }

  if (counts.flattenedText > 0) {
    notes.push(`${plural(counts.flattenedText, 'text layer was', 'text layers were')} turned into pixels and cannot be edited as text.`)
  }

  if (counts.flattenedSmartObjects > 0) {
    notes.push(`${plural(counts.flattenedSmartObjects, 'smart object was', 'smart objects were')} turned into pixels.`)
  }

  if (counts.skippedAdjustments > 0) {
    notes.push(`${plural(counts.skippedAdjustments, 'adjustment layer was', 'adjustment layers were')} left out, so colours may differ from Photoshop.`)
  }

  if (counts.ignoredEffects > 0) {
    notes.push(`Layer effects such as shadows and strokes on ${plural(counts.ignoredEffects, 'layer', 'layers')} are not shown.`)
  }

  if (counts.unsupportedBlends > 0) {
    notes.push(`${plural(counts.unsupportedBlends, 'layer uses', 'layers use')} a blend mode that is not supported and ${counts.unsupportedBlends === 1 ? 'is' : 'are'} shown normally.`)
  }

  return notes
}
