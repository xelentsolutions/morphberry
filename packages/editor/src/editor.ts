import { assertPixelCount } from '@morphberry/core'
import {
  cache,
  Canvas,
  Ellipse,
  FabricImage,
  type FabricObject,
  Gradient,
  Line,
  Path,
  PencilBrush,
  Polygon,
  Rect,
  Shadow,
  Textbox,
  util,
} from 'fabric'
import { boxBlur, coverScale } from '@morphberry/image-engine'
import {
  arrowPath,
  boxFromPoints,
  centredBox,
  clampBox,
  flipMatrix,
  polygonPoints,
  quarterTurnMatrix,
  rotateAboutMatrix,
  transformBox,
  withOpacity,
  type Box,
  type Matrix,
  type Point,
} from './geometry'
import { History } from './history'
import { edgePixels } from './maskMath'
import type { ImportedDocument } from './psd'
import { backgroundEraseMask, fixRedEye, healPatch, resampleStroke, toHex } from './pixelTools'
import { SelectionMask, type SelectionMode } from './selection'

export type EditorTool =
  | 'select'
  | 'crop'
  | 'marquee'
  | 'lasso'
  | 'eyedropper'
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'bgeraser'
  | 'gradient'
  | 'burn'
  | 'clone'
  | 'heal'
  | 'redeye'
  | 'type'
  | 'shape'
  | 'hand'
  | 'zoom'
export type ShapeKind = 'rectangle' | 'rounded' | 'ellipse' | 'line' | 'arrow' | 'polygon'
export type LayerKind = 'brush' | 'text' | 'shape' | 'pixels'

export interface BrushOptions {
  size: number
  /** 0–100; lower values give a softer edge. */
  hardness: number
  /** 0–100. */
  opacity: number
  color: string
}

export interface TextOptions {
  fontFamily: string
  fontSize: number
  bold: boolean
  align: 'left' | 'center' | 'right'
  color: string
  /** 0–100. */
  opacity: number
}

export interface ShapeOptions {
  kind: ShapeKind
  filled: boolean
  fill: string
  stroke: string
  strokeWidth: number
  /** 0–100. */
  opacity: number
  /** Number of corners for the polygon shape. */
  sides: number
}

export interface SelectionOptions {
  /** How a new marquee or lasso shape combines with the existing selection. */
  mode: SelectionMode
  /** Edge softness in image pixels. */
  feather: number
  marqueeShape: 'rectangle' | 'ellipse'
  lassoKind: 'freehand' | 'polygon'
}

/** Settings for the tools that do not have their own options type above. Sizes are in image pixels. */
export interface ToolOptions {
  pencil: { size: number }
  eraser: { size: number; hardness: number }
  bgeraser: { size: number; tolerance: number }
  gradient: { kind: 'linear' | 'radial'; from: string; to: string; opacity: number }
  /** Burn darkens, dodge lightens. Strength is 1–100. */
  tone: { mode: 'burn' | 'dodge'; size: number; strength: number }
  clone: { size: number; hardness: number }
  heal: { size: number }
  redeye: { size: number }
  /** Whether a click with the zoom tool zooms in or out. Holding Alt does the opposite. */
  zoom: { mode: 'in' | 'out' }
}

export interface LayerInfo {
  id: string
  name: string
  kind: LayerKind
  visible: boolean
  selected: boolean
}

export interface EditorState {
  tool: EditorTool
  /** Which options the side panel should show. */
  panel: EditorTool | 'none'
  layers: LayerInfo[]
  canUndo: boolean
  canRedo: boolean
  zoom: number
  /** Size of the exported image in pixels. */
  size: { width: number; height: number }
  hasCrop: boolean
  /** Size of the crop frame while the crop tool is active. */
  cropFrame: { width: number; height: number } | null
  hasSelection: boolean
  /** The pixel selection made with the marquee and lasso tools. */
  selection: SelectionOptions & { active: boolean; drawingPolygon: boolean }
  brush: BrushOptions
  text: TextOptions
  shape: ShapeOptions
  options: ToolOptions
  /** The colour last taken with the eye dropper. */
  picked: string | null
  /** Whether a clone source point has been set. */
  cloneSource: boolean
  /** A layer is selected and there is a selection to mask it with. */
  canMask: boolean
  /** The selected layer has a mask that can be removed. */
  canUnmask: boolean
  /** A short message about the last action, such as "No red found there." */
  notice: string | null
}

interface Snapshot {
  objects: Record<string, unknown>[]
  crop: Box | null
  /** Which version of the photo itself was showing (filters can replace it). */
  background: number
}

type Layered = FabricObject & {
  layerId?: string
  layerName?: string
  layerKind?: LayerKind
  shapeKind?: ShapeKind
}

const metaKeys = ['layerId', 'layerName', 'layerKind', 'shapeKind']

/** Tools whose strokes are drawn with Fabric's freehand brush. */
function isPaintTool(tool: EditorTool): boolean {
  return tool === 'brush' || tool === 'pencil' || tool === 'eraser' || tool === 'burn'
}

/** Tools that read the pointer themselves and work on pixels or selections. */
const directTools: EditorTool[] = ['marquee', 'lasso', 'eyedropper', 'bgeraser', 'gradient', 'clone', 'heal', 'redeye', 'hand', 'zoom']
const topLeft = { originX: 'left', originY: 'top' } as const
const minZoom = 0.02
const maxZoom = 32
/** Space kept between the image and the edge of the editing area, in screen pixels. */
const viewMargin = 16

/**
 * A layered image editor built on Fabric.js. The photo is a fixed background; every
 * brush stroke, text box and shape is its own layer above it. All coordinates are in
 * image pixels, so the export is always full resolution regardless of the zoom level.
 */
export class ImageEditor {
  private readonly canvas: Canvas
  private readonly history = new History<Snapshot>(50)
  private image = { width: 1, height: 1 }
  private crop: Box | null = null
  private cropFrame: Rect | null = null
  private cropAspect: number | null = null
  private zoom = 1
  /** Size of the editing area on screen. The canvas always has exactly this size. */
  private stage = { width: 800, height: 600 }
  /** Where the top-left corner of the visible image sits inside the editing area, in screen pixels. */
  private pan = { x: 0, y: 0 }
  /** While true the image is kept fitted to the editing area; any manual zoom or pan turns it off. */
  private autoFit = true
  private panFrom: Point | null = null
  private spacePan = false
  /** Versions of the photo, so undo can bring back the one from before a filter changed it. */
  private backgrounds = new Map<number, HTMLCanvasElement>()
  private backgroundVersion = 0
  private nextBackground = 1
  /** True while a straighten angle is only being previewed, so crop furniture stays out of the way. */
  private straightening = false
  /** A click or drag in progress with the zoom tool. */
  private zoomDrag: { start: Point; current: Point; screen: Point; out: boolean } | null = null
  private tool: EditorTool = 'select'
  private restoring: Promise<void> = Promise.resolve()
  private busy = false
  private drawing: { start: Point; preview: FabricObject | null } | null = null
  private commitTimer: ReturnType<typeof setTimeout> | undefined
  private nextLayer = 1
  private mask: SelectionMask | null = null
  private selection: SelectionOptions = { mode: 'replace', feather: 0, marqueeShape: 'rectangle', lassoKind: 'freehand' }
  private marquee: { start: Point; current: Point; mode: SelectionMode } | null = null
  private lasso: { points: Point[]; cursor: Point; mode: SelectionMode; polygon: boolean } | null = null
  private ants: { canvas: HTMLCanvasElement; image: ImageData; edges: Uint32Array } | null = null
  private antsTimer: ReturnType<typeof setInterval> | undefined
  private antsOffset = 0
  /** The selection as an image, ready to clip new strokes and shapes. */
  private clip: { box: Box; ready: Promise<HTMLImageElement> } | null = null
  private exporting = false
  /** Serialised form of the newest history entry, used to skip no-op commits. */
  private lastCommitted = ''

  private brush: BrushOptions = { size: 12, hardness: 100, opacity: 100, color: '#e11d48' }
  private options: ToolOptions = {
    pencil: { size: 2 },
    eraser: { size: 40, hardness: 100 },
    bgeraser: { size: 60, tolerance: 25 },
    gradient: { kind: 'linear', from: '#e11d48', to: '#fde047', opacity: 100 },
    tone: { mode: 'burn', size: 60, strength: 40 },
    clone: { size: 60, hardness: 60 },
    heal: { size: 40 },
    redeye: { size: 60 },
    zoom: { mode: 'in' },
  }
  private picked: string | null = null
  private picking = false
  private cloneSource: Point | null = null
  private cloneOffset: Point | null = null
  /** A stroke in progress for the clone, healing and background eraser tools. */
  private stroke: Point[] | null = null
  /** A drag in progress for the gradient and red-eye tools. */
  private drag: { start: Point; current: Point } | null = null
  private pointer: Point | null = null
  private scratch: HTMLCanvasElement | null = null
  private notice: string | null = null
  private text: TextOptions = {
    fontFamily: 'Arial',
    fontSize: 48,
    bold: false,
    align: 'left',
    color: '#ffffff',
    opacity: 100,
  }
  private shape: ShapeOptions = {
    kind: 'rectangle',
    filled: false,
    fill: '#fde047',
    stroke: '#e11d48',
    strokeWidth: 6,
    opacity: 100,
    sides: 6,
  }

  constructor(
    element: HTMLCanvasElement,
    private readonly onChange: (state: EditorState) => void,
  ) {
    this.canvas = new Canvas(element, {
      preserveObjectStacking: true,
      uniformScaling: false,
      stopContextMenu: true,
    })

    this.canvas.on('mouse:down', (event) => {
      if (this.tool === 'hand' || this.spacePan) {
        this.panFrom = { x: event.viewportPoint.x, y: event.viewportPoint.y }
        this.canvas.setCursor('grabbing')
      } else if (this.tool === 'zoom') {
        const point = { x: event.scenePoint.x, y: event.scenePoint.y }
        this.zoomDrag = {
          start: point,
          current: point,
          screen: { x: event.viewportPoint.x, y: event.viewportPoint.y },
          // Alt reverses the direction chosen in the panel.
          out: (this.options.zoom.mode === 'out') !== event.e.altKey,
        }
      } else {
        this.onPointerDown(event.scenePoint, event.e)
      }
    })
    this.canvas.on('mouse:dblclick', () => this.finishLasso())
    this.canvas.on('mouse:move', (event) => {
      if (this.panFrom) {
        this.panBy(event.viewportPoint.x - this.panFrom.x, event.viewportPoint.y - this.panFrom.y)
        this.panFrom = { x: event.viewportPoint.x, y: event.viewportPoint.y }
        this.canvas.setCursor('grabbing')
      } else if (this.zoomDrag) {
        this.zoomDrag.current = { x: event.scenePoint.x, y: event.scenePoint.y }
        this.canvas.requestRenderAll()
      } else {
        this.onPointerMove(event.scenePoint)
      }
    })
    this.canvas.on('mouse:up', () => {
      if (this.panFrom) {
        this.panFrom = null
        this.canvas.setCursor('grab')
      } else if (this.zoomDrag) {
        this.finishZoom()
      } else {
        this.onPointerUp()
      }
    })
    this.canvas.on('mouse:out', () => {
      this.pointer = null
      this.canvas.requestRenderAll()
    })
    this.canvas.on('path:created', ({ path }) => {
      this.finishPath(path)
    })
    this.canvas.on('object:modified', () => this.commit())
    this.canvas.on('text:editing:exited', ({ target }) => {
      if (target.text.trim() === '') {
        this.canvas.remove(target)
      }

      this.commit()
    })
    this.canvas.on('object:scaling', () => this.emit())
    this.canvas.on('selection:created', () => this.onSelection())
    this.canvas.on('selection:updated', () => this.onSelection())
    this.canvas.on('selection:cleared', () => this.emit())
    this.canvas.on('after:render', ({ ctx }) => this.drawOverlays(ctx))
  }

  // ----- Document -----

  /** Starts a new document from a photo. */
  loadImage(source: ImageBitmap | HTMLCanvasElement): void {
    assertPixelCount(source.width, source.height)
    const base = document.createElement('canvas')
    base.width = source.width
    base.height = source.height
    base.getContext('2d')!.drawImage(source, 0, 0)

    this.canvas.remove(...this.canvas.getObjects())
    this.canvas.backgroundImage = new FabricImage(base, { ...topLeft, left: 0, top: 0 })
    this.backgrounds.clear()
    this.backgrounds.set(0, base)
    this.backgroundVersion = 0
    this.nextBackground = 1
    this.image = { width: source.width, height: source.height }
    this.crop = null
    this.cropFrame = null
    this.tool = 'select'
    this.mask = new SelectionMask(source.width, source.height)
    this.clip = null
    this.marquee = null
    this.lasso = null

    // Start with sizes that look sensible on this photo, whatever its resolution.
    const longest = Math.max(source.width, source.height)
    this.brush.size = Math.max(4, Math.round(longest / 120))
    const medium = Math.max(10, Math.round(longest / 30))
    this.options.pencil.size = Math.max(1, Math.round(longest / 600))
    this.options.eraser.size = medium
    this.options.bgeraser.size = medium
    this.options.tone.size = medium
    this.options.clone.size = medium
    this.options.heal.size = Math.max(8, Math.round(longest / 50))
    this.options.redeye.size = medium
    this.cloneSource = null
    this.cloneOffset = null
    this.stroke = null
    this.drag = null
    this.notice = null
    this.shape.strokeWidth = Math.max(2, Math.round(longest / 250))
    this.text.fontSize = Math.max(16, Math.round(source.height / 14))

    this.applyTool()
    this.refit()
    const initial = this.snapshot()
    this.history.reset(initial)
    this.lastCommitted = JSON.stringify(initial)
    this.emit()
  }

  /**
   * Starts a new document from a layered file such as a PSD. The bottom layer becomes the
   * photo when it covers the whole picture; every other layer is added above it.
   */
  async loadDocument(imported: ImportedDocument): Promise<void> {
    const photo = document.createElement('canvas')
    photo.width = imported.width
    photo.height = imported.height
    const [first, ...rest] = imported.layers
    const covers =
      first !== undefined &&
      first.visible &&
      first.opacity === 100 &&
      first.blend === 'source-over' &&
      first.left <= 0 &&
      first.top <= 0 &&
      first.left + first.canvas.width >= imported.width &&
      first.top + first.canvas.height >= imported.height

    if (covers) {
      photo.getContext('2d')!.drawImage(first.canvas, first.left, first.top)
    }

    this.loadImage(photo)
    this.busy = true

    try {
      for (const layer of covers ? rest : imported.layers) {
        // Layers are stored as images so that undo can save and restore them.
        const image = new Image()
        image.src = layer.canvas.toDataURL('image/png')
        await image.decode()

        const object = new FabricImage(image, {
          ...topLeft,
          left: layer.left,
          top: layer.top,
          opacity: layer.opacity / 100,
          visible: layer.visible,
          globalCompositeOperation: layer.blend,
        })
        this.tag(object, 'pixels', layer.name)
        this.canvas.add(object)
      }
    } finally {
      this.busy = false
    }

    // The freshly opened file is the starting point: there is nothing to undo yet.
    const initial = this.snapshot()
    this.history.reset(initial)
    this.lastCommitted = JSON.stringify(initial)
    this.notice = imported.notes.length > 0 ? imported.notes.join(' ') : null
    this.canvas.requestRenderAll()
    this.emit()
  }

  private view(): Box {
    return this.cropFrame || !this.crop ? { x: 0, y: 0, ...this.image } : this.crop
  }

  /** Keeps the image centred when it fits, and stops it being dragged out of sight when it does not. */
  private clampPan(): void {
    const view = this.view()
    const clamp = (pan: number, content: number, available: number): number =>
      content <= available - viewMargin * 2
        ? (available - content) / 2
        : Math.min(viewMargin, Math.max(available - content - viewMargin, pan))

    this.pan = {
      x: clamp(this.pan.x, view.width * this.zoom, this.stage.width),
      y: clamp(this.pan.y, view.height * this.zoom, this.stage.height),
    }
  }

  private applyView(): void {
    const view = this.view()
    this.clampPan()
    this.canvas.setViewportTransform([
      this.zoom,
      0,
      0,
      this.zoom,
      this.pan.x - view.x * this.zoom,
      this.pan.y - view.y * this.zoom,
    ])
    this.rebuildAnts()
    this.canvas.requestRenderAll()
  }

  /** Tells the editor how much screen space it has. The image is re-fitted unless the person has zoomed or panned. */
  fit(width: number, height: number): void {
    this.stage = { width: Math.max(50, Math.round(width)), height: Math.max(50, Math.round(height)) }
    this.canvas.setDimensions(this.stage)

    if (this.autoFit) {
      this.refit()
    } else {
      this.applyView()
    }

    this.emit()
  }

  private refit(): void {
    const view = this.view()
    this.zoom = Math.max(
      minZoom,
      Math.min(1, (this.stage.width - viewMargin * 2) / view.width, (this.stage.height - viewMargin * 2) / view.height),
    )
    this.autoFit = true
    this.applyView()
  }

  /**
   * Zooms in or out. `at` is the screen point (inside the editing area) that should stay
   * still, such as the mouse position; it defaults to the centre.
   */
  zoomBy(factor: number, at?: Point): void {
    this.zoomTo(this.zoom * factor, at)
  }

  /** Sets an exact zoom level, where 1 shows the image at its real size. */
  zoomTo(level: number, at?: Point): void {
    const anchor = at ?? { x: this.stage.width / 2, y: this.stage.height / 2 }
    const zoom = Math.min(maxZoom, Math.max(minZoom, level))
    const ratio = zoom / this.zoom
    this.pan = { x: anchor.x - (anchor.x - this.pan.x) * ratio, y: anchor.y - (anchor.y - this.pan.y) * ratio }
    this.zoom = zoom
    this.autoFit = false
    this.applyView()
    this.emit()
  }

  /** A click zooms in or out around the click; dragging a box zooms in until that box fills the editing area. */
  private finishZoom(): void {
    const drag = this.zoomDrag
    this.zoomDrag = null

    if (!drag) {
      return
    }

    const box = boxFromPoints(drag.start, drag.current)
    const dragged = box.width * this.zoom >= 6 || box.height * this.zoom >= 6

    if (!dragged || drag.out) {
      this.zoomBy(drag.out ? 0.5 : 2, drag.screen)

      return
    }

    const view = this.view()
    const zoom = Math.min(
      maxZoom,
      Math.max(
        minZoom,
        Math.min(
          (this.stage.width - viewMargin * 2) / Math.max(1, box.width),
          (this.stage.height - viewMargin * 2) / Math.max(1, box.height),
        ),
      ),
    )
    this.zoom = zoom
    this.pan = {
      x: this.stage.width / 2 - (box.x + box.width / 2 - view.x) * zoom,
      y: this.stage.height / 2 - (box.y + box.height / 2 - view.y) * zoom,
    }
    this.autoFit = false
    this.applyView()
    this.emit()
  }

  private toolCursor(): string {
    const tool = this.tool

    if (tool === 'zoom') {
      return this.options.zoom.mode === 'in' ? 'zoom-in' : 'zoom-out'
    }

    return tool === 'hand' ? 'grab' : tool === 'shape' || directTools.includes(tool) ? 'crosshair' : tool === 'type' ? 'text' : 'default'
  }

  /** Moves the image by a distance in screen pixels. */
  panBy(dx: number, dy: number): void {
    this.pan = { x: this.pan.x + dx, y: this.pan.y + dy }
    this.autoFit = false
    this.applyView()
  }

  /** While true (Space held), dragging moves the image whatever tool is active. */
  setSpacePan(active: boolean): void {
    if (active === this.spacePan) {
      return
    }

    this.spacePan = active

    if (active) {
      this.canvas.isDrawingMode = false
      this.canvas.selection = false
      this.canvas.skipTargetFind = true
      this.canvas.defaultCursor = 'grab'
      this.canvas.setCursor('grab')
    } else {
      this.panFrom = null
      this.applyTool()
      this.canvas.setCursor(this.canvas.defaultCursor)
    }
  }

  zoomToFit(): void {
    this.refit()
    this.emit()
  }

  // ----- Tools -----

  setTool(tool: EditorTool): void {
    if (tool === this.tool) {
      return
    }

    if (this.tool === 'crop') {
      this.endCrop()
    }

    this.marquee = null
    this.lasso = null
    this.stroke = null
    this.drag = null
    this.zoomDrag = null
    this.picking = false
    this.notice = null
    this.tool = tool
    this.applyTool()

    if (tool === 'crop') {
      this.beginCrop()
    }

    this.emit()
  }

  private applyTool(): void {
    const tool = this.tool
    const painting = isPaintTool(tool)
    // Tools that handle the pointer themselves instead of selecting or drawing Fabric objects.
    const direct = directTools.includes(tool)
    this.canvas.isDrawingMode = painting
    this.canvas.selection = tool === 'select'
    this.canvas.skipTargetFind = tool === 'type' || tool === 'shape' || direct
    this.canvas.defaultCursor = this.toolCursor()

    if (tool !== 'select') {
      this.canvas.discardActiveObject()
    }

    if (painting) {
      this.configureBrush()
    }

    this.canvas.requestRenderAll()
  }

  private configureBrush(): void {
    const brush = new PencilBrush(this.canvas)
    let width = this.brush.size
    let color = withOpacity(this.brush.color, this.brush.opacity)
    let blur = (1 - this.brush.hardness / 100) * this.brush.size * 0.6
    brush.decimate = 2

    if (this.tool === 'pencil') {
      // A thin, fully hard line in the current colour, following the pointer exactly.
      width = this.options.pencil.size
      color = withOpacity(this.brush.color, 100)
      blur = 0
      brush.decimate = 0
    } else if (this.tool === 'eraser') {
      // Shown as a pale trail while dragging; it becomes a real hole when the stroke ends.
      width = this.options.eraser.size
      color = 'rgba(255, 255, 255, 0.6)'
      blur = (1 - this.options.eraser.hardness / 100) * width * 0.6
    } else if (this.tool === 'burn') {
      const { mode, size, strength } = this.options.tone
      const shade = mode === 'burn' ? 0 : 255
      width = size
      color = `rgba(${shade}, ${shade}, ${shade}, ${(strength / 100) * 0.6})`
      blur = size * 0.35
    }

    brush.width = width
    brush.color = color
    brush.shadow = blur > 0.5 ? new Shadow({ blur, color, offsetX: 0, offsetY: 0 }) : null
    this.canvas.freeDrawingBrush = brush
  }

  /** Turns a finished freehand stroke into the right kind of layer for the active tool. */
  private finishPath(path: FabricObject): void {
    if (this.tool === 'eraser') {
      // "destination-out" makes the stroke remove whatever is underneath it.
      path.set({ stroke: '#000000', globalCompositeOperation: 'destination-out' })

      if (path.shadow) {
        path.shadow.color = '#000000'
      }

      this.tag(path, 'brush', 'Eraser stroke')
    } else if (this.tool === 'burn') {
      const burn = this.options.tone.mode === 'burn'
      // Multiplying by a dark grey darkens; screening with a light grey lightens.
      path.set({ globalCompositeOperation: burn ? 'multiply' : 'screen' })
      this.tag(path, 'brush', burn ? 'Burn stroke' : 'Dodge stroke')
    } else {
      this.tag(path, 'brush', this.tool === 'pencil' ? 'Pencil stroke' : 'Brush stroke')
    }

    void this.clipToSelection(path).then(() => this.commit())
  }

  setToolOptions<K extends keyof ToolOptions>(tool: K, options: Partial<ToolOptions[K]>): void {
    Object.assign(this.options[tool], options)

    if (isPaintTool(this.tool)) {
      this.configureBrush()
    }

    // The zoom cursor shows a plus or a minus depending on the chosen direction.
    this.canvas.defaultCursor = this.toolCursor()
    this.canvas.setCursor(this.canvas.defaultCursor)
    this.canvas.requestRenderAll()
    this.emit()
  }

  setBrush(options: Partial<BrushOptions>): void {
    Object.assign(this.brush, options)

    if (this.tool === 'brush') {
      this.configureBrush()
    }

    this.emit()
  }

  setText(options: Partial<TextOptions>): void {
    Object.assign(this.text, options)
    const target = this.selected()

    if (options.fontFamily) {
      // Forget measurements taken before the font finished loading, or the text box keeps the wrong width.
      cache.clearFontCache(options.fontFamily)
    }

    if (target instanceof Textbox) {
      target.set(this.textProps())
      target.initDimensions()
      target.setCoords()
      this.canvas.requestRenderAll()
      this.commitSoon()
    }

    this.emit()
  }

  setShape(options: Partial<ShapeOptions>): void {
    Object.assign(this.shape, options)
    const target = this.selected()

    if (target?.layerKind === 'shape') {
      target.set(this.shapeStyle(target.shapeKind ?? 'rectangle'))
      this.canvas.requestRenderAll()
      this.commitSoon()
    }

    this.emit()
  }

  private textProps(): Record<string, unknown> {
    return {
      fontFamily: this.text.fontFamily,
      fontSize: this.text.fontSize,
      fontWeight: this.text.bold ? 'bold' : 'normal',
      textAlign: this.text.align,
      fill: this.text.color,
      opacity: this.text.opacity / 100,
    }
  }

  private shapeStyle(kind: ShapeKind): Record<string, unknown> {
    const open = kind === 'line' || kind === 'arrow'

    return {
      fill: !open && this.shape.filled ? this.shape.fill : null,
      stroke: this.shape.stroke,
      strokeWidth: this.shape.strokeWidth,
      strokeUniform: true,
      strokeLineCap: 'round',
      strokeLineJoin: 'round',
      opacity: this.shape.opacity / 100,
    }
  }

  private tag(object: FabricObject, kind: LayerKind, name: string, shapeKind?: ShapeKind): void {
    Object.assign(object as Layered, {
      layerId: `layer-${this.nextLayer++}`,
      layerName: name,
      layerKind: kind,
      shapeKind,
    })
  }

  // ----- Pointer handling for the type and shape tools -----

  private onPointerDown(point: Point, event: { shiftKey: boolean; altKey: boolean }): void {
    if (this.tool === 'marquee') {
      this.marquee = { start: { x: point.x, y: point.y }, current: { x: point.x, y: point.y }, mode: this.modeFor(event) }

      return
    }

    if (this.tool === 'lasso') {
      this.lassoDown({ x: point.x, y: point.y }, event)

      return
    }

    if (directTools.includes(this.tool)) {
      this.directDown({ x: point.x, y: point.y }, event)

      return
    }

    if (this.tool === 'type') {
      this.addText(point)
    } else if (this.tool === 'shape') {
      this.drawing = { start: { x: point.x, y: point.y }, preview: null }
    }
  }

  private onPointerMove(point: Point): void {
    this.pointer = { x: point.x, y: point.y }

    if (this.directMove(this.pointer)) {
      return
    }

    if (this.marquee) {
      this.marquee.current = { x: point.x, y: point.y }
      this.canvas.requestRenderAll()

      return
    }

    if (this.lasso) {
      const last = this.lasso.points[this.lasso.points.length - 1]!
      this.lasso.cursor = { x: point.x, y: point.y }

      if (!this.lasso.polygon && Math.hypot(point.x - last.x, point.y - last.y) >= 1.5 / this.zoom) {
        this.lasso.points.push({ x: point.x, y: point.y })
      }

      this.canvas.requestRenderAll()

      return
    }

    if (!this.drawing) {
      return
    }

    if (this.drawing.preview) {
      this.canvas.remove(this.drawing.preview)
    }

    this.drawing.preview = this.buildShape(this.drawing.start, point)
    this.canvas.add(this.drawing.preview)
    this.canvas.requestRenderAll()
  }

  private onPointerUp(): void {
    if (this.directUp()) {
      return
    }

    if (this.marquee) {
      this.finishMarquee()

      return
    }

    if (this.lasso && !this.lasso.polygon) {
      this.finishLasso()

      return
    }

    const drawing = this.drawing
    this.drawing = null

    if (!drawing?.preview) {
      return
    }

    const shape = drawing.preview

    if (shape.getScaledWidth() < 3 && shape.getScaledHeight() < 3) {
      this.canvas.remove(shape)

      return
    }

    shape.setCoords()
    void this.clipToSelection(shape).then(() => this.commit())
  }

  private buildShape(from: Point, to: Point): FabricObject {
    const kind = this.shape.kind
    const style = this.shapeStyle(kind)
    const box = boxFromPoints(from, to)
    let shape: FabricObject

    switch (kind) {
      case 'rectangle':
      case 'rounded': {
        const radius = kind === 'rounded' ? Math.min(box.width, box.height) * 0.18 : 0
        shape = new Rect({ ...topLeft, left: box.x, top: box.y, width: box.width, height: box.height, rx: radius, ry: radius, ...style })
        break
      }
      case 'ellipse':
        shape = new Ellipse({ ...topLeft, left: box.x, top: box.y, rx: box.width / 2, ry: box.height / 2, ...style })
        break
      case 'line':
        shape = new Line([from.x, from.y, to.x, to.y], style)
        break
      case 'arrow':
        shape = new Path(arrowPath(from, to, Math.max(14, this.shape.strokeWidth * 4)), style)
        break
      case 'polygon':
        shape = new Polygon(polygonPoints(box, this.shape.sides), style)
        break
    }

    const names: Record<ShapeKind, string> = {
      rectangle: 'Rectangle',
      rounded: 'Rounded rectangle',
      ellipse: 'Ellipse',
      line: 'Line',
      arrow: 'Arrow',
      polygon: 'Polygon',
    }
    this.tag(shape, 'shape', names[kind], kind)

    return shape
  }

  private addText(point: Point): void {
    const view = this.view()
    const text = new Textbox('Text', {
      ...topLeft,
      left: point.x,
      top: point.y,
      width: Math.max(120, Math.min(view.width * 0.5, view.x + view.width - point.x)),
      ...this.textProps(),
    })
    this.tag(text, 'text', 'Text')
    this.canvas.add(text)

    // Back to the select tool so the new text can be moved, resized and rotated.
    this.tool = 'select'
    this.applyTool()
    this.canvas.setActiveObject(text)
    text.enterEditing()
    text.selectAll()
    this.commit()
  }

  /** True while the user is typing into a text layer, so shortcuts must be ignored. */
  isEditingText(): boolean {
    const target = this.canvas.getActiveObject()

    return target instanceof Textbox && target.isEditing
  }

  // ----- Crop (non-destructive: layers and the full photo are kept) -----

  private beginCrop(): void {
    const full = { x: 0, y: 0, ...this.image }
    const start = this.crop ?? centredBox(full, this.cropAspect, 0.85)
    const frame = new Rect({
      ...topLeft,
      left: start.x,
      top: start.y,
      width: start.width,
      height: start.height,
      fill: 'rgba(0,0,0,0)',
      stroke: '#ffffff',
      strokeWidth: 1,
      strokeUniform: true,
      lockRotation: true,
      cornerColor: '#ffffff',
      cornerStrokeColor: '#000000',
      transparentCorners: false,
      borderColor: '#ffffff',
      excludeFromExport: true,
    })
    frame.setControlVisible('mtr', false)

    this.layerObjects().forEach((object) => (object.evented = false))
    this.cropFrame = frame
    this.canvas.add(frame)
    this.applyCropAspect()
    this.refit()
    this.canvas.setActiveObject(frame)
  }

  private endCrop(): void {
    if (this.cropFrame) {
      this.canvas.remove(this.cropFrame)
      this.cropFrame = null
    }

    this.canvas.uniformScaling = false
    this.layerObjects().forEach((object) => (object.evented = true))
    this.refit()
  }

  private applyCropAspect(): void {
    const frame = this.cropFrame

    if (!frame) {
      return
    }

    const locked = this.cropAspect !== null
    this.canvas.uniformScaling = locked
    ;(['ml', 'mr', 'mt', 'mb'] as const).forEach((control) => frame.setControlVisible(control, !locked))
  }

  /** Null lets the frame be resized freely; a number locks it to width ÷ height. */
  setCropAspect(aspect: number | null): void {
    this.cropAspect = aspect
    const frame = this.cropFrame

    if (frame && aspect) {
      const box = centredBox({ x: 0, y: 0, ...this.image }, aspect, 0.9)
      frame.set({ left: box.x, top: box.y, width: box.width, height: box.height, scaleX: 1, scaleY: 1 })
      frame.setCoords()
    }

    this.applyCropAspect()
    this.canvas.requestRenderAll()
    this.emit()
  }

  private frameBox(): Box | null {
    const frame = this.cropFrame

    return frame
      ? clampBox(
          { x: frame.left, y: frame.top, width: frame.width * frame.scaleX, height: frame.height * frame.scaleY },
          this.image.width,
          this.image.height,
        )
      : null
  }

  applyCrop(): void {
    const box = this.frameBox()

    if (!box) {
      return
    }

    const full = box.x === 0 && box.y === 0 && box.width === this.image.width && box.height === this.image.height
    this.crop = full ? null : box
    this.setTool('select')
    this.commit()
  }

  cancelCrop(): void {
    this.setTool('select')
  }

  resetCrop(): void {
    this.crop = null

    if (this.tool === 'crop') {
      this.setTool('select')
    } else {
      this.refit()
    }

    this.commit()
  }

  private drawOverlays(context: CanvasRenderingContext2D): void {
    // Overlays are screen furniture and must never end up in an exported image.
    if (this.exporting) {
      return
    }

    // The clone preview copies from the canvas itself, so it must be drawn before other overlays.
    this.drawClonePreview(context)
    this.dimOutsideCrop(context)
    this.drawAnts(context)
    this.drawSelectionPreview(context)
    this.drawToolPreview(context)

    // The canvas is larger than the image, so anything outside the image or the crop is cut away.
    const view = this.view()
    context.save()
    context.globalCompositeOperation = 'destination-in'
    context.fillStyle = '#000000'
    context.fillRect(this.pan.x, this.pan.y, view.width * this.zoom, view.height * this.zoom)
    context.restore()
  }

  private dimOutsideCrop(context: CanvasRenderingContext2D): void {
    const box = this.frameBox()

    if (!box || this.straightening) {
      return
    }

    const z = this.zoom
    const view = this.view()
    context.save()
    context.fillStyle = 'rgba(0, 0, 0, 0.55)'
    context.beginPath()
    context.rect(0, 0, this.canvas.width, this.canvas.height)
    context.rect((box.x - view.x) * z + this.pan.x, (box.y - view.y) * z + this.pan.y, box.width * z, box.height * z)
    context.fill('evenodd')
    context.restore()
  }

  // ----- Pixel selection (marquee and lasso) -----

  /** Shift adds, Alt subtracts, Shift+Alt intersects; otherwise the mode set in the panel. */
  private modeFor(event: { shiftKey: boolean; altKey: boolean }): SelectionMode {
    if (event.shiftKey && event.altKey) {
      return 'intersect'
    }

    return event.shiftKey ? 'add' : event.altKey ? 'subtract' : this.selection.mode
  }

  private finishMarquee(): void {
    const marquee = this.marquee
    this.marquee = null

    if (!marquee || !this.mask) {
      return
    }

    const box = boxFromPoints(marquee.start, marquee.current)

    if (box.width < 2 && box.height < 2) {
      // A plain click with the marquee clears the selection, as in other editors.
      if (marquee.mode === 'replace') {
        this.mask.clear()
      }
    } else {
      const ellipse = this.selection.marqueeShape === 'ellipse'
      this.mask.combine((context) => {
        context.beginPath()

        if (ellipse) {
          context.ellipse(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2, 0, 0, Math.PI * 2)
        } else {
          context.rect(box.x, box.y, box.width, box.height)
        }

        context.fill()
      }, marquee.mode)
    }

    this.selectionChanged()
  }

  private lassoDown(point: Point, event: { shiftKey: boolean; altKey: boolean }): void {
    const polygon = this.selection.lassoKind === 'polygon'

    if (!this.lasso) {
      this.lasso = { points: [point], cursor: point, mode: this.modeFor(event), polygon }
      this.emit()

      return
    }

    // Polygon in progress: clicking near the first corner closes it, anywhere else adds a corner.
    const first = this.lasso.points[0]!
    const closing = this.lasso.points.length >= 3 && Math.hypot(point.x - first.x, point.y - first.y) < 10 / this.zoom

    if (closing) {
      this.finishLasso()
    } else {
      this.lasso.points.push(point)
      this.canvas.requestRenderAll()
    }
  }

  /** Closes the lasso path and applies it. Called on mouse release, double-click or Enter. */
  finishLasso(): void {
    const lasso = this.lasso
    this.lasso = null

    if (!lasso || !this.mask) {
      return
    }

    if (lasso.points.length >= 3) {
      this.mask.combine((context) => {
        context.beginPath()
        lasso.points.forEach((point, index) =>
          index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y),
        )
        context.closePath()
        context.fill()
      }, lasso.mode)
    } else if (!lasso.polygon && lasso.mode === 'replace') {
      this.mask.clear()
    }

    this.selectionChanged()
  }

  cancelLasso(): void {
    this.lasso = null
    this.canvas.requestRenderAll()
    this.emit()
  }

  setSelectionOptions(options: Partial<SelectionOptions>): void {
    Object.assign(this.selection, options)

    if (options.feather !== undefined) {
      this.prepareClip()
    }

    if (options.lassoKind !== undefined) {
      this.lasso = null
      this.canvas.requestRenderAll()
    }

    this.emit()
  }

  selectAll(): void {
    this.mask?.selectAll()
    this.selectionChanged()
  }

  deselect(): void {
    this.lasso = null
    this.mask?.clear()
    this.selectionChanged()
  }

  invertSelection(): void {
    this.mask?.invert()
    this.selectionChanged()
  }

  private selectionChanged(): void {
    this.prepareClip()
    this.rebuildAnts()
    this.canvas.requestRenderAll()
    this.emit()
  }

  /** Builds the image that clips new brush strokes and shapes to the selection. */
  private prepareClip(): void {
    const mask = this.mask
    const box = mask?.bounds(this.selection.feather * 2)

    if (!mask || !box) {
      this.clip = null

      return
    }

    const s = mask.scale
    const crop = document.createElement('canvas')
    crop.width = Math.max(1, Math.round(box.width * s))
    crop.height = Math.max(1, Math.round(box.height * s))
    crop
      .getContext('2d')!
      .drawImage(mask.feathered(this.selection.feather), box.x * s, box.y * s, box.width * s, box.height * s, 0, 0, crop.width, crop.height)

    const image = new Image()
    image.src = crop.toDataURL('image/png')
    this.clip = { box, ready: image.decode().then(() => image) }
  }

  /** Keeps a new stroke or shape inside the selection, when there is one. */
  private async clipToSelection(object: FabricObject): Promise<void> {
    const clip = this.clip

    if (!clip) {
      return
    }

    const image = await clip.ready
    object.clipPath = new FabricImage(image, {
      ...topLeft,
      left: clip.box.x,
      top: clip.box.y,
      scaleX: clip.box.width / image.naturalWidth,
      scaleY: clip.box.height / image.naturalHeight,
      absolutePositioned: true,
    })
    object.dirty = true
    this.canvas.requestRenderAll()
  }

  /** Finds the selection's outline at screen resolution for the moving dashed border. */
  private rebuildAnts(): void {
    const mask = this.mask

    if (!mask || mask.isEmpty) {
      this.ants = null
      clearInterval(this.antsTimer)
      this.antsTimer = undefined

      return
    }

    const shrink = Math.min(1, 1600 / Math.max(this.canvas.width, this.canvas.height))
    const width = Math.max(1, Math.round(this.canvas.width * shrink))
    const height = Math.max(1, Math.round(this.canvas.height * shrink))
    const view = this.view()
    const s = mask.scale

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.imageSmoothingEnabled = false
    const scale = (this.zoom * shrink) / s
    context.drawImage(
      mask.canvas,
      (this.pan.x - view.x * this.zoom) * shrink,
      (this.pan.y - view.y * this.zoom) * shrink,
      mask.canvas.width * scale,
      mask.canvas.height * scale,
    )
    // A selection that runs off-screen should not get an outline along the screen edge.
    const edges = edgePixels(context.getImageData(0, 0, width, height).data, width, height, false)

    this.ants = { canvas, image: new ImageData(width, height), edges }
    this.paintAnts()

    this.antsTimer ??= setInterval(() => {
      this.antsOffset = (this.antsOffset + 1) % 8
      this.paintAnts()
      this.canvas.requestRenderAll()
    }, 160)
  }

  private paintAnts(): void {
    const ants = this.ants

    if (!ants) {
      return
    }

    const { data, width } = ants.image

    for (const index of ants.edges) {
      const x = index % width
      const y = (index - x) / width
      const shade = ((x + y + this.antsOffset) >> 2) & 1 ? 255 : 0
      data[index * 4] = shade
      data[index * 4 + 1] = shade
      data[index * 4 + 2] = shade
      data[index * 4 + 3] = 255
    }

    ants.canvas.getContext('2d')!.putImageData(ants.image, 0, 0)
  }

  private drawAnts(context: CanvasRenderingContext2D): void {
    if (this.ants) {
      context.save()
      context.imageSmoothingEnabled = false
      context.drawImage(this.ants.canvas, 0, 0, this.canvas.width, this.canvas.height)
      context.restore()
    }
  }

  /** Outline of the marquee or lasso shape while it is being drawn. */
  private drawSelectionPreview(context: CanvasRenderingContext2D): void {
    if (!this.marquee && !this.lasso) {
      return
    }

    const view = this.view()
    const z = this.zoom
    const sx = (point: Point): number => (point.x - view.x) * z + this.pan.x
    const sy = (point: Point): number => (point.y - view.y) * z + this.pan.y

    context.save()
    context.beginPath()

    if (this.marquee) {
      const box = boxFromPoints(this.marquee.start, this.marquee.current)
      const left = (box.x - view.x) * z + this.pan.x
      const top = (box.y - view.y) * z + this.pan.y

      if (this.selection.marqueeShape === 'ellipse') {
        context.ellipse(left + (box.width * z) / 2, top + (box.height * z) / 2, (box.width * z) / 2, (box.height * z) / 2, 0, 0, Math.PI * 2)
      } else {
        context.rect(left, top, box.width * z, box.height * z)
      }
    } else if (this.lasso) {
      this.lasso.points.forEach((point, index) =>
        index === 0 ? context.moveTo(sx(point), sy(point)) : context.lineTo(sx(point), sy(point)),
      )

      if (this.lasso.polygon) {
        context.lineTo(sx(this.lasso.cursor), sy(this.lasso.cursor))
      }
    }

    context.lineWidth = 1
    context.strokeStyle = '#000000'
    context.stroke()
    context.setLineDash([4, 4])
    context.strokeStyle = '#ffffff'
    context.stroke()
    context.restore()
  }

  // ----- Actions on the selected pixels (each adds a layer, so the photo is never altered) -----

  private maskPatch(patch: HTMLCanvasElement, box: Box): void {
    const context = patch.getContext('2d')!
    context.globalCompositeOperation = 'destination-in'
    context.imageSmoothingQuality = 'high'
    context.drawImage(this.mask!.feathered(this.selection.feather), -box.x, -box.y, this.image.width, this.image.height)
    context.globalCompositeOperation = 'source-over'
  }

  private async addPixelLayer(patch: HTMLCanvasElement, box: Box, name: string, extra: Record<string, unknown> = {}): Promise<FabricObject> {
    const image = new Image()
    image.src = patch.toDataURL('image/png')
    await image.decode()

    const layer = new FabricImage(image, { ...topLeft, left: box.x, top: box.y, ...extra })
    this.tag(layer, 'pixels', name)
    this.canvas.add(layer)
    this.canvas.requestRenderAll()
    this.commit()

    return layer
  }

  /** Blurs what is visible inside the selection. `strength` is 1–100. */
  async blurSelection(strength: number): Promise<void> {
    const radius = Math.max(1, (strength / 100) * 0.05 * Math.max(this.image.width, this.image.height))
    const box = this.mask?.bounds(this.selection.feather * 2 + radius * 2)

    if (!box) {
      return
    }

    const patch = this.renderRegion(box)
    const context = patch.getContext('2d', { willReadFrequently: true })!
    const pixels = context.getImageData(0, 0, patch.width, patch.height)
    boxBlur(pixels.data, pixels.width, pixels.height, radius)
    context.putImageData(pixels, 0, 0)
    this.maskPatch(patch, box)
    await this.addPixelLayer(patch, box, 'Blurred area')
  }

  private solidPatch(box: Box, color: string): HTMLCanvasElement {
    const patch = document.createElement('canvas')
    patch.width = box.width
    patch.height = box.height
    const context = patch.getContext('2d')!
    context.fillStyle = color
    context.fillRect(0, 0, box.width, box.height)
    this.maskPatch(patch, box)

    return patch
  }

  async fillSelection(color: string): Promise<void> {
    const box = this.mask?.bounds(this.selection.feather * 2)

    if (box) {
      await this.addPixelLayer(this.solidPatch(box, color), box, 'Filled area')
    }
  }

  /** Makes the selected area transparent, through every layer below. */
  async eraseSelection(): Promise<void> {
    const box = this.mask?.bounds(this.selection.feather * 2)

    if (box) {
      await this.addPixelLayer(this.solidPatch(box, '#000000'), box, 'Erased area', {
        globalCompositeOperation: 'destination-out',
      })
    }
  }

  /** Copies what is visible inside the selection to a new layer that can be moved. */
  async copySelection(): Promise<void> {
    const box = this.mask?.bounds(this.selection.feather * 2)

    if (!box) {
      return
    }

    const patch = this.renderRegion(box)
    this.maskPatch(patch, box)
    const layer = await this.addPixelLayer(patch, box, 'Copied pixels')
    this.setTool('select')
    this.canvas.setActiveObject(layer)
    this.canvas.requestRenderAll()
    this.emit()
  }

  // ----- Eye dropper, gradient, red eye, clone stamp, spot healing, background eraser -----

  private directDown(point: Point, event: { shiftKey: boolean; altKey: boolean }): void {
    this.notice = null

    switch (this.tool) {
      case 'eyedropper':
        this.picking = true
        this.pickColour(point)
        break
      case 'gradient':
      case 'redeye':
        this.drag = { start: point, current: point }
        break
      case 'clone':
        if (event.altKey) {
          this.cloneSource = point
          this.cloneOffset = null
          this.canvas.requestRenderAll()
          this.emit()
        } else if (!this.cloneSource) {
          this.notice = 'Hold Alt and click the area you want to copy from first.'
          this.emit()
        } else {
          // The distance to the source stays fixed from the first stroke on, as in other editors.
          this.cloneOffset ??= {
            x: Math.round(this.cloneSource.x - point.x),
            y: Math.round(this.cloneSource.y - point.y),
          }
          this.stroke = [point]
        }
        break
      case 'heal':
      case 'bgeraser':
        this.stroke = [point]
        break
    }
  }

  /** Returns true when the movement belonged to one of these tools. */
  private directMove(point: Point): boolean {
    if (this.picking) {
      this.pickColour(point)

      return true
    }

    if (this.drag) {
      this.drag.current = point
      this.canvas.requestRenderAll()

      return true
    }

    if (this.stroke) {
      const last = this.stroke[this.stroke.length - 1]!

      if (Math.hypot(point.x - last.x, point.y - last.y) >= 1 / this.zoom) {
        this.stroke.push(point)
      }

      this.canvas.requestRenderAll()

      return true
    }

    // Keep the round brush cursor following the pointer.
    if (this.brushCursorSize() > 0) {
      this.canvas.requestRenderAll()
    }

    return false
  }

  private directUp(): boolean {
    if (this.picking) {
      this.picking = false

      return true
    }

    const drag = this.drag
    const stroke = this.stroke
    this.drag = null
    this.stroke = null

    if (drag) {
      void (this.tool === 'gradient' ? this.finishGradient(drag) : this.finishRedEye(drag))

      return true
    }

    if (stroke) {
      const finish =
        this.tool === 'clone'
          ? this.finishClone(stroke)
          : this.tool === 'heal'
            ? this.finishHeal(stroke)
            : this.finishBackgroundErase(stroke)
      void finish.catch(() => {
        this.notice = 'That could not be applied. Try a smaller area.'
        this.emit()
      })

      return true
    }

    return false
  }

  /** Takes the visible colour under the pointer and makes it the drawing colour. */
  private pickColour(point: Point): void {
    const x = Math.floor(point.x)
    const y = Math.floor(point.y)

    if (x < 0 || y < 0 || x >= this.image.width || y >= this.image.height) {
      return
    }

    const pixel = this.renderRegion({ x, y, width: 1, height: 1 }).getContext('2d')!.getImageData(0, 0, 1, 1).data

    if (pixel[3]! > 0) {
      this.picked = toHex(pixel[0]!, pixel[1]!, pixel[2]!)
      this.brush.color = this.picked
      this.emit()
    }
  }

  private async finishGradient(drag: { start: Point; current: Point }): Promise<void> {
    const length = Math.hypot(drag.current.x - drag.start.x, drag.current.y - drag.start.y)

    if (length < 3) {
      return
    }

    // The gradient fills the selection if there is one, otherwise the whole visible image.
    const area = this.mask?.bounds(this.selection.feather * 2) ?? this.view()
    const { kind, from, to, opacity } = this.options.gradient
    const startX = drag.start.x - area.x
    const startY = drag.start.y - area.y
    const colorStops = [
      { offset: 0, color: from },
      { offset: 1, color: to },
    ]
    const fill =
      kind === 'linear'
        ? new Gradient({
            type: 'linear',
            gradientUnits: 'pixels',
            coords: { x1: startX, y1: startY, x2: drag.current.x - area.x, y2: drag.current.y - area.y },
            colorStops,
          })
        : new Gradient({
            type: 'radial',
            gradientUnits: 'pixels',
            coords: { x1: startX, y1: startY, r1: 0, x2: startX, y2: startY, r2: length },
            colorStops,
          })

    const layer = new Rect({
      ...topLeft,
      left: area.x,
      top: area.y,
      width: area.width,
      height: area.height,
      strokeWidth: 0,
      opacity: opacity / 100,
      fill,
    })
    this.tag(layer, 'pixels', 'Gradient')
    this.canvas.add(layer)
    await this.clipToSelection(layer)
    this.canvas.requestRenderAll()
    this.commit()
  }

  private async finishRedEye(drag: { start: Point; current: Point }): Promise<void> {
    let area = boxFromPoints(drag.start, drag.current)
    const clicked = area.width < 4 && area.height < 4

    // A plain click corrects the whole red area touching the click, searching well beyond the cursor circle.
    if (clicked) {
      const reach = this.options.redeye.size * 2
      area = { x: drag.start.x - reach, y: drag.start.y - reach, width: reach * 2, height: reach * 2 }
    }

    const box = clampBox(area, this.image.width, this.image.height)
    const seed = clicked
      ? { x: drag.start.x - box.x, y: drag.start.y - box.y, radius: this.options.redeye.size / 2 }
      : undefined
    const patch = this.renderRegion(box)
    const context = patch.getContext('2d', { willReadFrequently: true })!
    const pixels = context.getImageData(0, 0, patch.width, patch.height)

    if (fixRedEye(pixels.data, pixels.width, pixels.height, seed) === 0) {
      this.notice = 'No red-eye was found there. Click directly on the red part of the eye.'
      this.emit()

      return
    }

    context.putImageData(pixels, 0, 0)
    this.maskPatchIfSelected(patch, box)
    await this.addPixelLayer(patch, box, 'Red-eye fix')
  }

  private strokeBounds(points: Point[], padding: number): Box {
    const xs = points.map((point) => point.x)
    const ys = points.map((point) => point.y)
    const left = Math.min(...xs) - padding
    const top = Math.min(...ys) - padding

    return clampBox(
      { x: left, y: top, width: Math.max(...xs) + padding - left, height: Math.max(...ys) + padding - top },
      this.image.width,
      this.image.height,
    )
  }

  /** The brush stroke as an opacity mask covering \`box\`. Lower hardness gives a softer edge. */
  private strokeMask(points: Point[], box: Box, size: number, hardness: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = box.width
    canvas.height = box.height
    const context = canvas.getContext('2d')!
    const blur = (1 - hardness / 100) * size * 0.5
    const first = points[0]!

    context.translate(-box.x, -box.y)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.lineWidth = Math.max(1, size - blur)
    context.strokeStyle = '#000000'

    if (blur > 0.5) {
      context.shadowColor = '#000000'
      context.shadowBlur = blur
    }

    context.beginPath()
    context.moveTo(first.x, first.y)
    points.slice(1).forEach((point) => context.lineTo(point.x, point.y))

    // A single click still needs a segment to draw a round dot.
    if (points.length === 1) {
      context.lineTo(first.x + 0.01, first.y)
    }

    context.stroke()

    return canvas
  }

  private maskPatchIfSelected(patch: HTMLCanvasElement, box: Box): void {
    if (this.mask && !this.mask.isEmpty) {
      this.maskPatch(patch, box)
    }
  }

  private async finishClone(points: Point[]): Promise<void> {
    const offset = this.cloneOffset

    if (!offset) {
      return
    }

    const { size, hardness } = this.options.clone
    const box = this.strokeBounds(points, size / 2 + 2)
    const patch = this.renderRegion({ x: box.x + offset.x, y: box.y + offset.y, width: box.width, height: box.height })
    const context = patch.getContext('2d')!
    context.globalCompositeOperation = 'destination-in'
    context.drawImage(this.strokeMask(points, box, size, hardness), 0, 0)
    context.globalCompositeOperation = 'source-over'
    this.maskPatchIfSelected(patch, box)
    await this.addPixelLayer(patch, box, 'Cloned area')
  }

  private async finishHeal(points: Point[]): Promise<void> {
    const size = this.options.heal.size
    const ring = Math.max(6, Math.round(size * 0.3))
    const spot = this.strokeBounds(points, size / 2 + 2)
    // The search area must be big enough to hold a matching patch on every side of the spot.
    const reach = Math.max(spot.width, spot.height) * 2 + ring * 4
    const region = clampBox(
      { x: spot.x - reach, y: spot.y - reach, width: spot.width + reach * 2, height: spot.height + reach * 2 },
      this.image.width,
      this.image.height,
    )

    if (region.width * region.height > 8_000_000) {
      this.notice = 'That area is too large to heal in one go. Use a smaller brush or shorter strokes.'
      this.emit()

      return
    }

    const pixels = this.renderRegion(region).getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, region.width, region.height)
    const shape = this.strokeMask(points, region, size, 70).getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, region.width, region.height).data
    const mask = new Uint8Array(region.width * region.height)

    for (let i = 0; i < mask.length; i++) {
      mask[i] = shape[i * 4 + 3]!
    }

    const healed = new ImageData(new Uint8ClampedArray(healPatch(pixels.data, region.width, region.height, mask, ring)), region.width, region.height)
    const whole = document.createElement('canvas')
    whole.width = region.width
    whole.height = region.height
    whole.getContext('2d')!.putImageData(healed, 0, 0)

    // Keep only the repaired part, so the new layer is no larger than it needs to be.
    const patch = document.createElement('canvas')
    patch.width = spot.width
    patch.height = spot.height
    patch.getContext('2d')!.drawImage(whole, region.x - spot.x, region.y - spot.y)
    this.maskPatchIfSelected(patch, spot)
    await this.addPixelLayer(patch, spot, 'Healed spot')
  }

  private async finishBackgroundErase(points: Point[]): Promise<void> {
    const { size, tolerance } = this.options.bgeraser
    const radius = size / 2
    const box = this.strokeBounds(points, radius + 1)
    const pixels = this.renderRegion(box).getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, box.width, box.height)
    const stamps = resampleStroke(points, Math.max(1, radius / 3)).map((point) => ({ x: point.x - box.x, y: point.y - box.y }))
    const mask = backgroundEraseMask(pixels.data, box.width, box.height, stamps, radius, (tolerance / 100) * 220)

    if (!mask.some((value) => value > 0)) {
      return
    }

    const hole = new ImageData(box.width, box.height)

    for (let i = 0; i < mask.length; i++) {
      hole.data[i * 4 + 3] = mask[i]!
    }

    const patch = document.createElement('canvas')
    patch.width = box.width
    patch.height = box.height
    patch.getContext('2d')!.putImageData(hole, 0, 0)
    this.maskPatchIfSelected(patch, box)
    await this.addPixelLayer(patch, box, 'Background erased', { globalCompositeOperation: 'destination-out' })
  }

  /** Diameter of the round cursor for the active tool, or 0 when it has none. */
  private brushCursorSize(): number {
    switch (this.tool) {
      case 'clone':
        return this.options.clone.size
      case 'heal':
        return this.options.heal.size
      case 'bgeraser':
        return this.options.bgeraser.size
      case 'redeye':
        return this.options.redeye.size
      default:
        return 0
    }
  }

  /** Shows the pixels being cloned while the stroke is still in progress. */
  private drawClonePreview(context: CanvasRenderingContext2D): void {
    const offset = this.cloneOffset

    if (this.tool !== 'clone' || !this.stroke || !offset) {
      return
    }

    const screen = context.canvas
    const density = screen.width / this.canvas.width
    const view = this.view()
    const k = this.zoom * density
    const scratch = (this.scratch ??= document.createElement('canvas'))

    if (scratch.width !== screen.width || scratch.height !== screen.height) {
      scratch.width = screen.width
      scratch.height = screen.height
    }

    const brush = scratch.getContext('2d')!
    brush.setTransform(1, 0, 0, 1, 0, 0)
    brush.globalCompositeOperation = 'source-over'
    brush.clearRect(0, 0, scratch.width, scratch.height)

    // Paint the stroke shape, then keep the shifted picture only where the stroke is.
    brush.setTransform(k, 0, 0, k, this.pan.x * density - view.x * k, this.pan.y * density - view.y * k)
    brush.lineCap = 'round'
    brush.lineJoin = 'round'
    brush.lineWidth = this.options.clone.size
    brush.beginPath()
    this.stroke.forEach((point, index) => (index === 0 ? brush.moveTo(point.x, point.y) : brush.lineTo(point.x, point.y)))

    if (this.stroke.length === 1) {
      brush.lineTo(this.stroke[0]!.x + 0.01, this.stroke[0]!.y)
    }

    brush.stroke()
    brush.setTransform(1, 0, 0, 1, 0, 0)
    brush.globalCompositeOperation = 'source-in'
    brush.drawImage(screen, -offset.x * k, -offset.y * k)

    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.drawImage(scratch, 0, 0)
    context.restore()
  }

  /** Brush cursors, stroke trails and drag guides for the pixel tools. */
  private drawToolPreview(context: CanvasRenderingContext2D): void {
    const view = this.view()
    const z = this.zoom
    const sx = (point: Point): number => (point.x - view.x) * z + this.pan.x
    const sy = (point: Point): number => (point.y - view.y) * z + this.pan.y
    const outline = (draw: () => void): void => {
      context.beginPath()
      draw()
      context.lineWidth = 1
      context.setLineDash([])
      context.strokeStyle = '#000000'
      context.stroke()
      context.setLineDash([4, 4])
      context.strokeStyle = '#ffffff'
      context.stroke()
    }

    context.save()

    if (this.stroke && this.tool !== 'clone') {
      // A pale trail shows where the tool will act when the mouse is released.
      context.beginPath()
      this.stroke.forEach((point, index) => (index === 0 ? context.moveTo(sx(point), sy(point)) : context.lineTo(sx(point), sy(point))))

      if (this.stroke.length === 1) {
        context.lineTo(sx(this.stroke[0]!) + 0.01, sy(this.stroke[0]!))
      }

      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.lineWidth = this.brushCursorSize() * z
      context.strokeStyle = 'rgba(255, 255, 255, 0.4)'
      context.stroke()
    }

    if (this.drag) {
      const { start, current } = this.drag

      if (this.tool === 'gradient') {
        outline(() => {
          context.moveTo(sx(start), sy(start))
          context.lineTo(sx(current), sy(current))
        })
      } else {
        const box = boxFromPoints(start, current)
        outline(() =>
          context.ellipse(
            (box.x + box.width / 2 - view.x) * z + this.pan.x,
            (box.y + box.height / 2 - view.y) * z + this.pan.y,
            (box.width * z) / 2,
            (box.height * z) / 2,
            0,
            0,
            Math.PI * 2,
          ),
        )
      }
    }

    if (this.zoomDrag && !this.zoomDrag.out) {
      const box = boxFromPoints(this.zoomDrag.start, this.zoomDrag.current)

      if (box.width * z >= 6 || box.height * z >= 6) {
        outline(() => context.rect((box.x - view.x) * z + this.pan.x, (box.y - view.y) * z + this.pan.y, box.width * z, box.height * z))
      }
    }

    const size = this.brushCursorSize()
    const pointer = this.pointer

    if (size > 0 && pointer && !this.drag) {
      outline(() => context.arc(sx(pointer), sy(pointer), Math.max(1, (size * z) / 2), 0, Math.PI * 2))
    }

    if (this.tool === 'clone' && this.cloneSource) {
      // A cross marks where pixels are being copied from; it moves with the brush once painting starts.
      const source = this.cloneOffset && pointer ? { x: pointer.x + this.cloneOffset.x, y: pointer.y + this.cloneOffset.y } : this.cloneSource
      const arm = 7
      outline(() => {
        context.moveTo(sx(source) - arm, sy(source))
        context.lineTo(sx(source) + arm, sy(source))
        context.moveTo(sx(source), sy(source) - arm)
        context.lineTo(sx(source), sy(source) + arm)
      })
    }

    context.restore()
  }

  // ----- Filters: reading pixels out and putting filtered pixels back -----

  /** The area a filter works on: the selection's bounding box, or the whole visible image. */
  filterArea(): Box {
    const view = this.view()

    return (
      this.mask?.bounds(this.selection.feather * 2) ?? {
        x: view.x,
        y: view.y,
        width: Math.round(view.width),
        height: Math.round(view.height),
      }
    )
  }

  /**
   * Full-size pixels of an area. "composite" is everything visible (photo plus layers);
   * "photo" is the photo alone, which is what a filter must read when its result will
   * replace the photo.
   */
  readPixels(source: 'composite' | 'photo', box: Box): ImageData {
    if (source === 'composite') {
      return this.renderRegion(box).getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, box.width, box.height)
    }

    const canvas = document.createElement('canvas')
    canvas.width = box.width
    canvas.height = box.height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(this.backgrounds.get(this.backgroundVersion)!, -box.x, -box.y)

    return context.getImageData(0, 0, box.width, box.height)
  }

  /** A reduced-size copy of the filter area, for previewing a filter while its settings change. */
  previewPixels(maxSide: number): { image: ImageData; scale: number } {
    const box = this.filterArea()
    const scale = Math.min(1, maxSide / Math.max(box.width, box.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(box.width * scale))
    canvas.height = Math.max(1, Math.round(box.height * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.imageSmoothingQuality = 'high'
    context.drawImage(this.renderRegion(box), 0, 0, canvas.width, canvas.height)

    return { image: context.getImageData(0, 0, canvas.width, canvas.height), scale }
  }

  private patchFrom(pixels: ImageData, box: Box): HTMLCanvasElement {
    const patch = document.createElement('canvas')
    patch.width = box.width
    patch.height = box.height
    patch.getContext('2d')!.putImageData(pixels, 0, 0)
    // With a selection, only the selected part of the result is used.
    this.maskPatchIfSelected(patch, box)

    return patch
  }

  /** Puts filtered pixels back: as a new layer above everything, or into the photo itself. */
  async applyPixels(pixels: ImageData, box: Box, output: 'layer' | 'photo', name: string): Promise<void> {
    const patch = this.patchFrom(pixels, box)

    if (output === 'layer') {
      await this.addPixelLayer(patch, box, name)

      return
    }

    const photo = document.createElement('canvas')
    photo.width = this.image.width
    photo.height = this.image.height
    const context = photo.getContext('2d')!
    context.drawImage(this.backgrounds.get(this.backgroundVersion)!, 0, 0)
    context.drawImage(patch, box.x, box.y)

    this.setBackground(photo)
    this.canvas.requestRenderAll()
    this.commit()
  }

  /** Makes a canvas the photo, remembering it as a new version for undo. */
  private setBackground(photo: HTMLCanvasElement): void {
    this.backgroundVersion = this.nextBackground++
    this.backgrounds.set(this.backgroundVersion, photo)

    // Old versions are dropped to bound memory; undo simply stops restoring the photo that far back.
    for (const version of [...this.backgrounds.keys()].sort((a, b) => a - b).slice(0, -8)) {
      this.backgrounds.delete(version)
    }

    this.canvas.backgroundImage = new FabricImage(photo, { ...topLeft, left: 0, top: 0 })
    this.image = { width: photo.width, height: photo.height }
  }

  // ----- Turning the whole document: quarter turns, mirroring and straightening -----

  private static placeBy(object: FabricObject, matrix: Matrix): void {
    util.applyTransformToObject(object, util.multiplyTransformMatrices(matrix, object.calcTransformMatrix()))

    // A mirror comes out as a negative scale; Fabric's own flip flags express it more cleanly.
    if (object.scaleX < 0) {
      object.set({ scaleX: -object.scaleX, flipX: !object.flipX })
    }

    if (object.scaleY < 0) {
      object.set({ scaleY: -object.scaleY, flipY: !object.flipY })
    }

    object.setCoords()
    object.dirty = true
  }

  /**
   * Applies one transform to everything in the document: the photo, every layer and its
   * mask, the crop and the selection. `size` is the photo's size afterwards.
   */
  private transformDocument(matrix: Matrix, size: { width: number; height: number }, turnCrop: boolean): void {
    const cropping = this.tool === 'crop'

    if (cropping) {
      this.endCrop()
    }

    const photo = document.createElement('canvas')
    photo.width = size.width
    photo.height = size.height
    const context = photo.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.setTransform(...matrix)
    context.drawImage(this.backgrounds.get(this.backgroundVersion)!, 0, 0)

    for (const layer of this.layerObjects()) {
      ImageEditor.placeBy(layer, matrix)

      if (layer.clipPath?.absolutePositioned) {
        ImageEditor.placeBy(layer.clipPath as FabricObject, matrix)
      }
    }

    if (this.crop && turnCrop) {
      this.crop = clampBox(transformBox(matrix, this.crop), size.width, size.height)
    }

    this.mask = this.mask?.transformed(matrix, size.width, size.height) ?? null
    this.cloneSource = null
    this.cloneOffset = null
    this.setBackground(photo)
    this.prepareClip()

    if (cropping) {
      this.beginCrop()
    } else if (this.autoFit) {
      this.refit()
    } else {
      this.applyView()
    }

    this.commit()
  }

  rotateDocument(direction: 'left' | 'right'): void {
    const { width, height } = this.image
    this.transformDocument(quarterTurnMatrix(direction, width, height), { width: height, height: width }, true)
  }

  flipDocument(axis: 'horizontal' | 'vertical'): void {
    const { width, height } = this.image
    this.transformDocument(flipMatrix(axis, width, height), { width, height }, true)
  }

  /** The straighten transform for the visible image: turned about its centre and enlarged to leave no empty corners. */
  private straightenFor(degrees: number): { centre: Point; cover: number } {
    const view = this.cropFrame || !this.crop ? { x: 0, y: 0, ...this.image } : this.crop

    return {
      centre: { x: view.x + view.width / 2, y: view.y + view.height / 2 },
      cover: coverScale(view.width, view.height, degrees),
    }
  }

  /**
   * Shows what a straighten angle would look like without changing anything, by turning
   * the canvas element itself. Pass 0 to stop previewing.
   */
  previewStraighten(degrees: number): void {
    const element = this.canvas.wrapperEl
    this.straightening = degrees !== 0

    if (this.cropFrame) {
      this.cropFrame.visible = !this.straightening
    }

    if (this.straightening) {
      const { centre, cover } = this.straightenFor(degrees)
      const view = this.view()
      element.style.transformOrigin = `${(centre.x - view.x) * this.zoom + this.pan.x}px ${(centre.y - view.y) * this.zoom + this.pan.y}px`
      element.style.transform = `rotate(${degrees}deg) scale(${cover})`
    } else {
      element.style.transform = ''
    }

    this.canvas.requestRenderAll()
  }

  /** Turns the whole document by a small angle to level it. The picture keeps its size. */
  straightenDocument(degrees: number): void {
    this.previewStraighten(0)

    if (degrees === 0) {
      return
    }

    const { centre, cover } = this.straightenFor(degrees)
    this.transformDocument(rotateAboutMatrix(centre.x, centre.y, degrees, cover), { ...this.image }, false)
  }

  /** The whole visible image as one flat picture with the filtered pixels laid over it, for a new document. */
  flattenWith(pixels: ImageData, box: Box): HTMLCanvasElement {
    const view = this.view()
    const flat = this.renderRegion({ x: view.x, y: view.y, width: Math.round(view.width), height: Math.round(view.height) })
    flat.getContext('2d')!.drawImage(this.patchFrom(pixels, box), box.x - view.x, box.y - view.y)

    return flat
  }

  // ----- Layer masks -----

  /** Hides the parts of the selected layer that lie outside the current selection. */
  async maskSelectedLayer(): Promise<void> {
    const layer = this.selected()

    if (!layer || !this.clip) {
      return
    }

    await this.clipToSelection(layer)
    this.commit()
  }

  unmaskSelectedLayer(): void {
    const layer = this.selected()

    if (!layer?.clipPath) {
      return
    }

    layer.clipPath = undefined
    layer.dirty = true
    this.canvas.requestRenderAll()
    this.commit()
  }

  // ----- Layers -----

  private layerObjects(): Layered[] {
    return (this.canvas.getObjects() as Layered[]).filter(
      (object) => object !== this.cropFrame && object !== this.drawing?.preview && object.layerId,
    )
  }

  private selected(): Layered | null {
    const active = this.canvas.getActiveObjects() as Layered[]

    return active.length === 1 && active[0]!.layerId ? active[0]! : null
  }

  private findLayer(id: string): Layered | undefined {
    return this.layerObjects().find((object) => object.layerId === id)
  }

  selectLayer(id: string): void {
    const layer = this.findLayer(id)

    if (layer?.visible) {
      this.setTool('select')
      this.canvas.setActiveObject(layer)
      this.canvas.requestRenderAll()
      this.onSelection()
    }
  }

  moveLayer(id: string, direction: 'up' | 'down'): void {
    const layer = this.findLayer(id)

    if (!layer) {
      return
    }

    if (direction === 'up') {
      this.canvas.bringObjectForward(layer)
    } else {
      this.canvas.sendObjectBackwards(layer)
    }

    this.canvas.requestRenderAll()
    this.commit()
  }

  toggleLayer(id: string): void {
    const layer = this.findLayer(id)

    if (!layer) {
      return
    }

    layer.visible = !layer.visible

    if (!layer.visible && this.canvas.getActiveObjects().includes(layer)) {
      this.canvas.discardActiveObject()
    }

    this.canvas.requestRenderAll()
    this.commit()
  }

  removeLayer(id: string): void {
    const layer = this.findLayer(id)

    if (layer) {
      this.canvas.discardActiveObject()
      this.canvas.remove(layer)
      this.commit()
    }
  }

  /** Deletes whatever is selected. Returns false when nothing was. */
  removeSelected(): boolean {
    const targets = (this.canvas.getActiveObjects() as Layered[]).filter((object) => object.layerId)

    if (targets.length === 0) {
      return false
    }

    this.canvas.discardActiveObject()
    this.canvas.remove(...targets)
    this.commit()

    return true
  }

  private onSelection(): void {
    const target = this.selected()

    // Load the selected layer's settings so the side panel edits that layer.
    if (target instanceof Textbox) {
      this.text = {
        fontFamily: target.fontFamily,
        fontSize: Math.round(target.fontSize),
        bold: target.fontWeight === 'bold',
        align: target.textAlign === 'center' || target.textAlign === 'right' ? target.textAlign : 'left',
        color: typeof target.fill === 'string' ? target.fill : this.text.color,
        opacity: Math.round(target.opacity * 100),
      }
    } else if (target?.layerKind === 'shape') {
      this.shape = {
        ...this.shape,
        kind: target.shapeKind ?? this.shape.kind,
        filled: typeof target.fill === 'string' && target.fill !== '',
        fill: typeof target.fill === 'string' && target.fill !== '' ? target.fill : this.shape.fill,
        stroke: typeof target.stroke === 'string' ? target.stroke : this.shape.stroke,
        strokeWidth: target.strokeWidth,
        opacity: Math.round(target.opacity * 100),
      }
    }

    this.emit()
  }

  // ----- History -----

  private snapshot(): Snapshot {
    return {
      objects: this.layerObjects().map((object) => object.toObject(metaKeys) as Record<string, unknown>),
      crop: this.crop ? { ...this.crop } : null,
      background: this.backgroundVersion,
    }
  }

  private commit(): void {
    clearTimeout(this.commitTimer)

    if (!this.busy) {
      this.record()
    }

    this.emit()
  }

  private record(): void {
    const snapshot = this.snapshot()
    const serialised = JSON.stringify(snapshot)

    if (serialised !== this.lastCommitted) {
      this.history.push(snapshot)
      this.lastCommitted = serialised
    }
  }

  /** Groups rapid changes, such as dragging a slider, into one undo step. */
  private commitSoon(): void {
    clearTimeout(this.commitTimer)
    this.commitTimer = setTimeout(() => this.commit(), 350)
  }

  undo(): void {
    this.flushPendingCommit()
    const snapshot = this.history.undo()

    if (snapshot) {
      this.restore(snapshot)
    }
  }

  redo(): void {
    this.flushPendingCommit()
    const snapshot = this.history.redo()

    if (snapshot) {
      this.restore(snapshot)
    }
  }

  private flushPendingCommit(): void {
    if (this.commitTimer !== undefined) {
      clearTimeout(this.commitTimer)
      this.commitTimer = undefined
      this.record()
    }
  }

  private restore(snapshot: Snapshot): void {
    // Restores run one after another so quick repeated undo presses cannot interleave.
    this.restoring = this.restoring.then(async () => {
      this.busy = true

      try {
        if (this.tool === 'crop') {
          this.endCrop()
          this.tool = 'select'
          this.applyTool()
        }

        const objects = await util.enlivenObjects<FabricObject>(snapshot.objects)
        this.canvas.discardActiveObject()
        this.canvas.remove(...this.canvas.getObjects())

        if (objects.length > 0) {
          this.canvas.add(...objects)
        }

        this.crop = snapshot.crop ? { ...snapshot.crop } : null

        const photo = this.backgrounds.get(snapshot.background)

        if (photo && snapshot.background !== this.backgroundVersion) {
          this.canvas.backgroundImage = new FabricImage(photo, { ...topLeft, left: 0, top: 0 })
          this.backgroundVersion = snapshot.background

          // A quarter turn changes the photo's shape, so undoing one must change it back.
          if (photo.width !== this.image.width || photo.height !== this.image.height) {
            this.image = { width: photo.width, height: photo.height }
            this.mask = new SelectionMask(photo.width, photo.height)
            this.prepareClip()
          }
        }

        this.lastCommitted = JSON.stringify(snapshot)
        this.refit()
      } finally {
        this.busy = false
      }

      this.emit()
    })
  }

  // ----- Output -----

  /** Renders the document at full resolution, with the crop applied. */
  toCanvas(): HTMLCanvasElement {
    if (this.tool === 'crop') {
      this.cancelCrop()
    }

    this.canvas.discardActiveObject()
    this.canvas.renderAll()

    const view = this.view()

    return this.renderRegion({ x: view.x, y: view.y, width: Math.round(view.width), height: Math.round(view.height) })
  }

  /** Renders part of the document (image coordinates) at full resolution, without overlays. */
  private renderRegion(box: Box): HTMLCanvasElement {
    const view = this.view()
    const z = this.zoom
    this.exporting = true

    try {
      const rendered = this.canvas.toCanvasElement(1 / z, {
        left: (box.x - view.x) * z + this.pan.x,
        top: (box.y - view.y) * z + this.pan.y,
        width: box.width * z,
        height: box.height * z,
      })

      if (rendered.width === box.width && rendered.height === box.height) {
        return rendered
      }

      // Rounding at the current zoom can leave the render a pixel off; correct it.
      const exact = document.createElement('canvas')
      exact.width = box.width
      exact.height = box.height
      exact.getContext('2d')!.drawImage(rendered, 0, 0, box.width, box.height)

      return exact
    } finally {
      this.exporting = false
    }
  }

  private emit(): void {
    const selected = this.selected()
    const active = this.canvas.getActiveObjects()
    const frame = this.frameBox()

    // The hand tool has no options, so it shows no panel.
    let panel: EditorState['panel'] = this.tool === 'hand' ? 'none' : this.tool

    if (this.tool === 'select') {
      panel = selected?.layerKind === 'text' ? 'type' : selected?.layerKind === 'shape' ? 'shape' : 'none'
    }

    this.onChange({
      tool: this.tool,
      panel,
      layers: this.layerObjects()
        .map((object) => ({
          id: object.layerId!,
          name:
            object instanceof Textbox
              ? object.text.replace(/\s+/g, ' ').trim().slice(0, 28) || 'Text'
              : (object.layerName ?? 'Layer'),
          kind: object.layerKind ?? 'shape',
          visible: object.visible,
          selected: active.includes(object),
        }))
        .reverse(),
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      zoom: this.zoom,
      size: this.crop && !this.cropFrame ? { width: this.crop.width, height: this.crop.height } : { ...this.image },
      hasCrop: this.crop !== null,
      cropFrame: frame ? { width: frame.width, height: frame.height } : null,
      hasSelection: active.some((object) => (object as Layered).layerId),
      selection: {
        ...this.selection,
        active: this.mask !== null && !this.mask.isEmpty,
        drawingPolygon: this.lasso?.polygon === true,
      },
      brush: { ...this.brush },
      text: { ...this.text },
      shape: { ...this.shape },
      options: structuredClone(this.options),
      picked: this.picked,
      cloneSource: this.cloneSource !== null,
      canMask: selected !== null && this.clip !== null,
      canUnmask: selected?.clipPath !== undefined && selected?.clipPath !== null,
      notice: this.notice,
    })
  }

  dispose(): void {
    clearTimeout(this.commitTimer)
    clearInterval(this.antsTimer)
    void this.canvas.dispose()
  }
}
