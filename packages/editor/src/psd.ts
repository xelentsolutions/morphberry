import { assertFileSize, assertPixelCount } from '@morphberry/core'
import { readPsd, type Layer } from 'ag-psd'
import { alphaBounds } from './maskMath'
import { blendFor, describePlan, planPsd } from './psdPlan'

/** One layer ready to be placed in the editor. */
export interface ImportedLayer {
  name: string
  canvas: HTMLCanvasElement
  left: number
  top: number
  /** 0 to 100. */
  opacity: number
  visible: boolean
  blend: GlobalCompositeOperation
}

/** A layered picture read from a file, bottom layer first. */
export interface ImportedDocument {
  width: number
  height: number
  layers: ImportedLayer[]
  /** What was simplified on the way in, in plain language. */
  notes: string[]
}

export class UnsupportedPsdError extends Error {
  constructor(message = 'This Photoshop file could not be opened. It may be damaged, or saved in a colour mode that is not supported (only RGB is).') {
    super(message)
    this.name = 'UnsupportedPsdError'
  }
}

export function isPsdFile(name: string, type: string): boolean {
  return type === 'image/vnd.adobe.photoshop' || /\.psd$/i.test(name)
}

function blank(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)

  return canvas
}

/**
 * A layer's own pixels with its layer mask applied. Photoshop stores a mask as a
 * greyscale picture, white where the layer shows; outside the mask's own rectangle a
 * single default value applies.
 */
function maskedPixels(layer: Layer): HTMLCanvasElement | null {
  const source = layer.canvas

  if (!source) {
    return null
  }

  const mask = layer.mask

  if (!mask?.canvas || mask.disabled) {
    return source
  }

  const result = blank(source.width, source.height)
  const context = result.getContext('2d', { willReadFrequently: true })!
  context.drawImage(source, 0, 0)
  const pixels = context.getImageData(0, 0, result.width, result.height)
  const maskData = mask.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, mask.canvas.width, mask.canvas.height)
  // The mask's position is usually given in document coordinates; shift it into the layer's.
  const offsetX = (mask.left ?? 0) - (mask.positionRelativeToLayer ? 0 : (layer.left ?? 0))
  const offsetY = (mask.top ?? 0) - (mask.positionRelativeToLayer ? 0 : (layer.top ?? 0))
  const outside = mask.defaultColor ?? 0

  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      const maskX = x - offsetX
      const maskY = y - offsetY
      const inside = maskX >= 0 && maskY >= 0 && maskX < maskData.width && maskY < maskData.height
      const amount = inside ? maskData.data[(maskY * maskData.width + maskX) * 4]! : outside
      const alpha = (y * pixels.width + x) * 4 + 3
      pixels.data[alpha] = (pixels.data[alpha]! * amount) / 255
    }
  }

  context.putImageData(pixels, 0, 0)

  return result
}

/** Draws a list of Photoshop layers (bottom first) onto a document-sized canvas, as Photoshop would show them. */
function composite(nodes: Layer[], width: number, height: number): HTMLCanvasElement {
  const canvas = blank(width, height)
  const context = canvas.getContext('2d')!
  const { steps } = planPsd(nodes)

  for (const step of steps) {
    if (step.node.hidden) {
      continue
    }

    const piece = renderStep(step.node, step.clipped, width, height)

    if (piece) {
      context.globalAlpha = step.node.opacity ?? 1
      context.globalCompositeOperation = blendFor(step.node.blendMode).blend
      context.drawImage(piece.canvas, piece.left, piece.top)
    }
  }

  context.globalAlpha = 1
  context.globalCompositeOperation = 'source-over'

  return canvas
}

/**
 * The pixels for one planned layer, before its own opacity and blend mode are applied:
 * a plain layer with its mask, or a merged group, in either case with any layers
 * clipped to it drawn on top inside its outline.
 */
function renderStep(node: Layer, clipped: Layer[], width: number, height: number): { canvas: HTMLCanvasElement; left: number; top: number } | null {
  const group = Array.isArray(node.children)
  const own = group ? composite(node.children!, width, height) : maskedPixels(node)

  if (!own) {
    return null
  }

  const visibleClipped = clipped.filter((layer) => !layer.hidden)

  if (!group && visibleClipped.length === 0) {
    return { canvas: own, left: node.left ?? 0, top: node.top ?? 0 }
  }

  // Merged results are built at document size, then trimmed to what they actually cover.
  const merged = blank(width, height)
  const context = merged.getContext('2d', { willReadFrequently: true })!
  context.drawImage(own, group ? 0 : (node.left ?? 0), group ? 0 : (node.top ?? 0))

  for (const layer of visibleClipped) {
    const piece = renderStep(layer, [], width, height)

    if (piece) {
      // "source-atop" keeps the clipped layer inside the pixels already drawn.
      context.globalCompositeOperation = 'source-atop'
      context.globalAlpha = layer.opacity ?? 1
      context.drawImage(piece.canvas, piece.left, piece.top)
    }
  }

  context.globalCompositeOperation = 'source-over'
  context.globalAlpha = 1

  const bounds = alphaBounds(context.getImageData(0, 0, width, height).data, width, height)

  if (!bounds) {
    return null
  }

  const trimmed = blank(bounds.width, bounds.height)
  trimmed.getContext('2d')!.drawImage(merged, -bounds.x, -bounds.y)

  return { canvas: trimmed, left: bounds.x, top: bounds.y }
}

/**
 * Reads a Photoshop file into layers the editor can show. Plain layers stay separate;
 * groups, masks and clipped layers are combined where the editor has no equivalent.
 */
export function readPsdDocument(bytes: Uint8Array): ImportedDocument {
  assertFileSize(bytes.byteLength)
  let psd

  try {
    psd = readPsd(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
      skipThumbnail: true,
      // A file can claim layers far larger than it contains; this stops it exhausting memory.
      totalMemoryLimit: 1536 * 1024 * 1024,
    })
  } catch {
    throw new UnsupportedPsdError()
  }

  assertPixelCount(psd.width, psd.height)
  const { steps, counts } = planPsd(psd.children ?? [])
  const layers: ImportedLayer[] = []

  for (const step of steps) {
    const piece = renderStep(step.node, step.clipped, psd.width, psd.height)

    if (piece) {
      layers.push({
        name: step.node.name?.trim() || (step.kind === 'group' ? 'Group' : 'Layer'),
        canvas: piece.canvas,
        left: piece.left,
        top: piece.top,
        opacity: Math.round((step.node.opacity ?? 1) * 100),
        visible: !step.node.hidden,
        blend: blendFor(step.node.blendMode).blend,
      })
    }
  }

  const notes = describePlan(counts)

  // A file saved without layers still carries one flattened picture.
  if (layers.length === 0) {
    if (!psd.canvas) {
      throw new UnsupportedPsdError('This Photoshop file has no layers or picture that can be shown.')
    }

    layers.push({ name: 'Background', canvas: psd.canvas, left: 0, top: 0, opacity: 100, visible: true, blend: 'source-over' })
  }

  return { width: psd.width, height: psd.height, layers, notes }
}
