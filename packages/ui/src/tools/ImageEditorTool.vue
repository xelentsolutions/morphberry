<script setup lang="ts">
import { ImageRestorer } from '@morphberry/ai-engine'
import { exportFileName, formatBytes, type JobContext, type ToolDefinition } from '@morphberry/core'
import {
  ImageEditor,
  isPsdFile,
  readPsdDocument,
  type EditorState,
  type EditorTool,
  type ImportedDocument,
  type SelectionMode,
  type ShapeKind,
} from '@morphberry/editor'
import {
  applyFilter,
  decodeImage,
  encodeCanvas,
  flattenOnWhite,
  runFilter,
  type BlurShape,
  type FilterSpec,
  type OutputFormat,
} from '@morphberry/image-engine'
import { getPlatform, type PickedFile } from '@morphberry/platform'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bandage,
  Blend,
  Bold,
  Brush,
  Crop,
  Download,
  Eraser,
  Plus,
  SlidersHorizontal,
  X,
  Eye,
  EyeOff,
  Flame,
  FlipHorizontal,
  FlipVertical,
  Hand,
  Lasso,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  ScanEye,
  Scissors,
  Search,
  Shapes,
  SquareDashed,
  Stamp,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Component } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import RangeField from '../components/RangeField.vue'
import ColorPicker from '../color/ColorPicker.vue'
import AspectRatioPicker from '../crop/AspectRatioPicker.vue'
import { ratioFor } from '../crop/cropPresets'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'
import { ensureFontLoaded, fontGroups } from '../settings/fonts'

const props = defineProps<{ tool: ToolDefinition }>()

const toolButtons: { id: EditorTool; label: string; key: string; icon: Component }[] = [
  { id: 'select', label: 'Select and move', key: 'V', icon: MousePointer2 },
  { id: 'hand', label: 'Hand: drag to move around the image', key: 'H', icon: Hand },
  { id: 'zoom', label: 'Zoom', key: 'Z', icon: Search },
  { id: 'crop', label: 'Crop', key: 'C', icon: Crop },
  { id: 'marquee', label: 'Marquee selection', key: 'M', icon: SquareDashed },
  { id: 'lasso', label: 'Lasso selection', key: 'L', icon: Lasso },
  { id: 'eyedropper', label: 'Eye dropper', key: 'I', icon: Pipette },
  { id: 'brush', label: 'Brush', key: 'B', icon: Brush },
  { id: 'pencil', label: 'Pencil', key: 'N', icon: Pencil },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
  { id: 'bgeraser', label: 'Background eraser', key: 'X', icon: Scissors },
  { id: 'gradient', label: 'Gradient', key: 'G', icon: Blend },
  { id: 'burn', label: 'Burn and dodge', key: 'O', icon: Flame },
  { id: 'clone', label: 'Clone stamp', key: 'S', icon: Stamp },
  { id: 'heal', label: 'Spot healing', key: 'J', icon: Bandage },
  { id: 'redeye', label: 'Red eye', key: 'R', icon: ScanEye },
  { id: 'type', label: 'Text', key: 'T', icon: Type },
  { id: 'shape', label: 'Shape', key: 'U', icon: Shapes },
]

const shapeKinds: { value: ShapeKind; label: string }[] = [
  { value: 'rectangle', label: 'Rectangle' },
  { value: 'rounded', label: 'Rounded rectangle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'line', label: 'Line' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'polygon', label: 'Polygon' },
]

const selectionModes: { value: SelectionMode; label: string; hint: string }[] = [
  { value: 'replace', label: 'New', hint: 'Start a new selection' },
  { value: 'add', label: 'Add', hint: 'Add to the selection (or hold Shift)' },
  { value: 'subtract', label: 'Subtract', hint: 'Remove from the selection (or hold Alt)' },
  { value: 'intersect', label: 'Intersect', hint: 'Keep only the overlap (or hold Shift+Alt)' },
]

const zoomModes = [
  { value: 'in', label: 'Zoom in' },
  { value: 'out', label: 'Zoom out' },
] as const

const toneModes = [
  { value: 'burn', label: 'Burn (darken)' },
  { value: 'dodge', label: 'Dodge (lighten)' },
] as const

const blurStrength = ref(40)
const fillColor = ref('#000000')

const fontError = ref<string | null>(null)

/** True when the selected text uses a font that is no longer offered (its source was turned off). */
function fontMissing(family: string): boolean {
  return !fontGroups.value.some((group) => group.fonts.includes(family))
}

/** Downloads or activates the font first, so the text is measured and exported in the real font. */
async function onFont(event: Event): Promise<void> {
  const family = textFrom(event)
  fontError.value = null

  try {
    await ensureFontLoaded(family)
  } catch (error) {
    fontError.value = error instanceof Error ? error.message : 'That font could not be loaded.'

    return
  }

  editor.value?.setText({ fontFamily: family })
}
const alignments = [
  { value: 'left', label: 'Align left', icon: AlignLeft },
  { value: 'center', label: 'Align centre', icon: AlignCenter },
  { value: 'right', label: 'Align right', icon: AlignRight },
] as const

const formats: { value: OutputFormat; label: string; extension: string }[] = [
  { value: 'image/png', label: 'PNG', extension: 'png' },
  { value: 'image/jpeg', label: 'JPEG', extension: 'jpg' },
  { value: 'image/webp', label: 'WebP', extension: 'webp' },
]

/** One open image. Each has its own editor, canvas, layers and undo history. */
interface EditorDoc {
  id: number
  name: string
  type: string
  editor: ImageEditor | null
  state: EditorState | null
  /** The picture to load once this document's canvas exists. */
  pending: ImageBitmap | HTMLCanvasElement | ImportedDocument | null
  saved: string | null
}

/** Everything the Filters panel offers: the pixel filters plus Super Zoom, which runs its own steps. */
type FilterKind = FilterSpec['kind'] | 'superzoom'
type FilterOutput = 'layer' | 'photo' | 'document'

const filterGroups: { label: string; filters: { kind: FilterKind; label: string }[] }[] = [
  {
    label: 'Blur',
    filters: [
      { kind: 'average', label: 'Average' },
      { kind: 'blur', label: 'Blur' },
      { kind: 'blur-more', label: 'Blur More' },
      { kind: 'box', label: 'Box Blur' },
      { kind: 'gaussian', label: 'Gaussian Blur' },
      { kind: 'lens', label: 'Lens Blur' },
      { kind: 'motion', label: 'Motion Blur' },
      { kind: 'radial', label: 'Radial Blur' },
      { kind: 'shape', label: 'Shape Blur' },
      { kind: 'smart', label: 'Smart Blur' },
      { kind: 'surface', label: 'Surface Blur' },
    ],
  },
  { label: 'Sharpen', filters: [{ kind: 'unsharp', label: 'Unsharp Mask' }] },
  { label: 'Retouch', filters: [{ kind: 'skin', label: 'Skin Smoothing' }] },
  { label: 'Enhance', filters: [{ kind: 'superzoom', label: 'Super Zoom' }] },
]

const filterOutputs: { value: FilterOutput; label: string }[] = [
  { value: 'layer', label: 'New layer' },
  { value: 'photo', label: 'Current layer (the photo)' },
  { value: 'document', label: 'New document' },
]

const stage = ref<HTMLElement | null>(null)
const docs = ref<EditorDoc[]>([])
const activeId = ref<number | null>(null)
const loadError = ref<string | null>(null)
const cropRatio = ref('free')
/** The straighten angle being previewed; it is applied when the slider is released. */
const straighten = ref(0)

function previewStraighten(degrees: number): void {
  straighten.value = degrees
  editor.value?.previewStraighten(degrees)
}

function applyStraighten(degrees: number): void {
  editor.value?.straightenDocument(degrees)
  straighten.value = 0
}
const format = ref<OutputFormat>('image/png')
const quality = ref(90)

const filterOpen = ref(false)
const filterKind = ref<FilterKind>('gaussian')
const filterOutput = ref<FilterOutput>('layer')
const filterSettings = reactive({
  radius: 12,
  shape: 'diamond' as BlurShape,
  angle: 0,
  distance: 40,
  amount: 30,
  mode: 'zoom' as 'spin' | 'zoom',
  threshold: 25,
  blur: 50,
  smoothness: 0,
  sharpenAmount: 100,
})

const zoomLevels = [1, 2, 4] as const
const superZoom = reactive({
  zoom: 2 as (typeof zoomLevels)[number],
  enhance: true,
  removeArtifacts: false,
  noise: 0,
  sharpen: 0,
})
const filterStage = ref<string | null>(null)
const previewCanvas = ref<HTMLCanvasElement | null>(null)
const previewSource = shallowRef<{ image: ImageData; scale: number } | null>(null)

const job = useJob<{ name: string; size: number; location?: string } | null>()
const filterJob = useJob<true>()

let nextDocId = 1
let observer: ResizeObserver | null = null

const source = computed(() => docs.value.find((doc) => doc.id === activeId.value) ?? null)
const editor = computed(() => source.value?.editor ?? null)
const state = computed(() => source.value?.state ?? null)
const saved = computed(() => source.value?.saved ?? null)

const filterLabel = computed(
  () => filterGroups.flatMap((group) => group.filters).find((filter) => filter.kind === filterKind.value)?.label ?? 'Filter',
)

/** Settings for the ordinary noise reduction and sharpening used by Super Zoom. */
function noiseSpec(amount: number): FilterSpec {
  return { kind: 'surface', radius: 1 + (amount / 100) * 5, threshold: 4 + amount * 0.2 }
}

function sharpenSpec(amount: number, zoom: number): FilterSpec {
  return { kind: 'unsharp', radius: 1.2 * zoom, amount: amount * 1.5 }
}

/** The pixel filter for the chosen entry, or null for Super Zoom, which is not a single filter. */
const filterSpec = computed<FilterSpec | null>(() => {
  const s = filterSettings

  switch (filterKind.value) {
    case 'superzoom':
      return null
    case 'unsharp':
      return { kind: 'unsharp', radius: s.radius, amount: s.sharpenAmount }
    case 'box':
    case 'gaussian':
    case 'lens':
      return { kind: filterKind.value, radius: s.radius }
    case 'shape':
      return { kind: 'shape', radius: s.radius, shape: s.shape }
    case 'motion':
      return { kind: 'motion', angle: s.angle, distance: s.distance }
    case 'radial':
      return { kind: 'radial', amount: s.amount, mode: s.mode }
    case 'smart':
    case 'surface':
      return { kind: filterKind.value, radius: s.radius, threshold: s.threshold }
    case 'skin':
      return { kind: 'skin', blur: s.blur, smoothness: s.smoothness }
    default:
      return { kind: filterKind.value }
  }
})

function fitToStage(): void {
  if (stage.value && stage.value.clientWidth > 0) {
    editor.value?.fit(stage.value.clientWidth, stage.value.clientHeight)
  }
}

/** Creates the editor for a document as soon as Vue has put its canvas on the page. */
function attachCanvas(id: number, element: unknown): void {
  const doc = docs.value.find((candidate) => candidate.id === id)

  if (!doc || doc.editor || !(element instanceof HTMLCanvasElement)) {
    return
  }

  // markRaw keeps Vue from wrapping the editor (and Fabric's canvas inside it) in reactive proxies.
  const created = markRaw(new ImageEditor(element, (next) => (doc.state = next)))
  doc.editor = created

  if (stage.value && stage.value.clientWidth > 0) {
    created.fit(stage.value.clientWidth, stage.value.clientHeight)
  }

  const pending = doc.pending
  doc.pending = null

  if (pending && 'layers' in pending) {
    // A layered file: its layers are added one by one, which takes a moment.
    void created.loadDocument(pending).catch(() => {
      loadError.value = `${doc.name}: its layers could not be loaded.`
    })
  } else if (pending) {
    created.loadImage(pending)

    if (pending instanceof ImageBitmap) {
      pending.close()
    }
  }
}

function addDocument(name: string, type: string, picture: ImageBitmap | HTMLCanvasElement | ImportedDocument): void {
  const id = nextDocId++
  docs.value.push({ id, name, type, editor: null, state: null, pending: picture, saved: null })
  activate(id)
}

function activate(id: number): void {
  editor.value?.setSpacePan(false)
  activeId.value = id
  const doc = source.value

  if (doc) {
    format.value = formats.some((option) => option.value === doc.type) ? (doc.type as OutputFormat) : 'image/png'
  }

  job.reset()
  filterJob.reset()
  // A hidden document has no size; fit it once it is the one on screen.
  void nextTick(fitToStage)
}

async function openFiles(files: PickedFile[]): Promise<void> {
  loadError.value = null

  for (const file of files) {
    try {
      if (isPsdFile(file.name, file.type)) {
        // Saved results default to PNG, since a PSD cannot be written back.
        addDocument(file.name, 'image/png', readPsdDocument(file.bytes))
      } else {
        addDocument(file.name, file.type, await decodeImage(file.bytes, file.type))
      }
    } catch (error) {
      loadError.value = `${file.name}: ${error instanceof Error ? error.message : 'this image could not be opened.'}`
    }
  }
}

async function browse(): Promise<void> {
  await openFiles(await (await getPlatform()).openFiles({ accept: props.tool.accepts, multiple: true }))
}

function closeDocument(id: number): void {
  const index = docs.value.findIndex((doc) => doc.id === id)
  const doc = docs.value[index]

  if (!doc) {
    return
  }

  if (doc.state?.canUndo && !window.confirm(`Close ${doc.name}? Changes you have not saved will be lost.`)) {
    return
  }

  doc.editor?.dispose()
  docs.value.splice(index, 1)

  if (activeId.value === id) {
    const neighbour = docs.value[Math.min(index, docs.value.length - 1)]

    if (neighbour) {
      activate(neighbour.id)
    } else {
      activeId.value = null
    }
  }
}

/** Ctrl (or Cmd) + wheel zooms around the pointer; a plain wheel moves the image. */
function onWheel(event: WheelEvent): void {
  const current = editor.value

  if (!current || !stage.value) {
    return
  }

  if (event.ctrlKey || event.metaKey) {
    const box = stage.value.getBoundingClientRect()
    // Trackpad pinches arrive as many small steps, mouse wheels as a few large ones.
    const factor = Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.0045)
    current.zoomBy(factor, { x: event.clientX - box.left, y: event.clientY - box.top })
  } else if (event.shiftKey) {
    current.panBy(-(event.deltaX || event.deltaY), 0)
  } else {
    current.panBy(-event.deltaX, -event.deltaY)
  }
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.code === 'Space') {
    editor.value?.setSpacePan(false)
  }
}

function releaseSpacePan(): void {
  editor.value?.setSpacePan(false)
}

onMounted(() => {
  observer = new ResizeObserver(fitToStage)
  observer.observe(stage.value!)
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', releaseSpacePan)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', releaseSpacePan)
  observer?.disconnect()
  docs.value.forEach((doc) => doc.editor?.dispose())
  artifactRemover?.dispose()
  enlarger?.dispose()
})

function onCropRatio(): void {
  const size = state.value?.size
  editor.value?.setCropAspect(ratioFor(cropRatio.value, size ? size.width / size.height : 1))
}

function onKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null
  const current = editor.value

  if (!current || current.isEditingText() || target?.closest('input, select, textarea, [role="dialog"]')) {
    return
  }

  if (event.code === 'Space') {
    event.preventDefault()
    current.setSpacePan(true)

    return
  }

  const key = event.key.toLowerCase()

  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') {
      event.preventDefault()
      event.shiftKey ? current.redo() : current.undo()
    } else if (key === 'y') {
      event.preventDefault()
      current.redo()
    } else if (key === '=' || key === '+') {
      event.preventDefault()
      current.zoomBy(1.25)
    } else if (key === '-') {
      event.preventDefault()
      current.zoomBy(0.8)
    } else if (key === '0') {
      event.preventDefault()
      current.zoomToFit()
    } else if (key === '1') {
      event.preventDefault()
      current.zoomTo(1)
    } else if (key === 'd') {
      event.preventDefault()
      current.deselect()
    } else if (key === 'a') {
      event.preventDefault()
      current.selectAll()
    } else if (key === 'i' && event.shiftKey) {
      event.preventDefault()
      current.invertSelection()
    }

    return
  }

  if (state.value?.selection.drawingPolygon && (key === 'enter' || key === 'escape')) {
    key === 'enter' ? current.finishLasso() : current.cancelLasso()

    return
  }

  const shortcut = toolButtons.find((button) => button.key.toLowerCase() === key)

  if (shortcut) {
    current.setTool(shortcut.id)
  } else if (key === 'delete' || key === 'backspace') {
    // Delete removes the selected layer; with only a pixel selection it erases that area.
    if (current.removeSelected()) {
      event.preventDefault()
    } else if (state.value?.selection.active) {
      event.preventDefault()
      void current.eraseSelection()
    }
  } else if (state.value?.tool === 'crop' && key === 'enter') {
    current.applyCrop()
  } else if (state.value?.tool === 'crop' && key === 'escape') {
    current.cancelCrop()
  }
}

function textFrom(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value
}

async function save(): Promise<void> {
  const doc = source.value
  const current = editor.value

  if (!current || !doc) {
    return
  }

  doc.saved = null
  const chosen = format.value
  const extension = formats.find((option) => option.value === chosen)!.extension

  const result = await job.run(async (context) => {
    await new Promise((resolve) => setTimeout(resolve))
    let canvas = current.toCanvas()
    context.progress(0.5)

    if (chosen === 'image/jpeg') {
      canvas = flattenOnWhite(canvas)
    }

    const bytes = await encodeCanvas(canvas, chosen, quality.value / 100)
    const name = exportFileName(doc.name, 'edited', extension)
    const outcome = await (await getPlatform()).saveFile({ name, type: chosen, bytes })

    return outcome.saved ? { name, size: bytes.byteLength, location: outcome.location } : null
  })

  if (result) {
    doc.saved = `Saved ${result.location ?? result.name} (${formatBytes(result.size)})`
  }
}

// ----- Filters -----

/** Takes a small copy of the area the filter will work on, to preview settings on. */
function refreshPreviewSource(): void {
  previewSource.value = filterOpen.value && editor.value && state.value ? editor.value.previewPixels(260) : null
}

function drawPreview(): void {
  const canvas = previewCanvas.value
  const preview = previewSource.value

  if (!canvas || !preview) {
    return
  }

  const pixels = new ImageData(new Uint8ClampedArray(preview.image.data), preview.image.width, preview.image.height)
  const spec = filterSpec.value

  if (spec) {
    applyFilter(pixels, spec, preview.scale)
  } else {
    // Super Zoom: the sliders can be previewed; the AI steps only run when it is applied.
    if (superZoom.noise > 0) {
      applyFilter(pixels, noiseSpec(superZoom.noise), preview.scale)
    }

    if (superZoom.sharpen > 0) {
      applyFilter(pixels, sharpenSpec(superZoom.sharpen, 1), preview.scale)
    }
  }

  canvas.width = pixels.width
  canvas.height = pixels.height
  canvas.getContext('2d')!.putImageData(pixels, 0, 0)
}

// The preview follows whichever document is showing, its layers, its crop and its selection.
watch(
  () => [filterOpen.value, activeId.value, state.value?.layers.length, state.value?.selection.active, state.value?.hasCrop, state.value?.canUndo],
  refreshPreviewSource,
)
watch([filterSpec, previewSource, previewCanvas, () => superZoom.noise, () => superZoom.sharpen], drawPreview, { flush: 'post' })

async function applyFilterToDocument(): Promise<void> {
  const doc = source.value
  const current = editor.value

  if (!current || !doc) {
    return
  }

  const spec = filterSpec.value
  const output = filterOutput.value
  const label = filterLabel.value

  if (!spec) {
    await applySuperZoom(doc.name, current)

    return
  }

  await filterJob.run(async (context) => {
    await new Promise((resolve) => setTimeout(resolve))
    const box = current.filterArea()
    // A result that replaces the photo must be made from the photo alone, not from the layers above it.
    const input = current.readPixels(output === 'photo' ? 'photo' : 'composite', box)
    context.progress(0.2)
    const result = await runFilter(input, spec, context.signal)
    context.progress(0.9)

    if (output === 'document') {
      const suffix = label.toLowerCase().replace(/\s+/g, '-')
      addDocument(exportFileName(doc.name, suffix, 'png'), 'image/png', current.flattenWith(result, box))
    } else {
      await current.applyPixels(result, box, output, label)
    }

    return true as const
  })
}

// ----- Super Zoom -----

let artifactRemover: ImageRestorer | null = null
let enlarger: ImageRestorer | null = null

function stepZoom(direction: 1 | -1): void {
  const next = zoomLevels[zoomLevels.indexOf(superZoom.zoom) + direction]

  if (next) {
    superZoom.zoom = next
  }
}

/** Plain enlargement, used when "Enhance image details" is off. */
function resizePixels(image: ImageData, factor: number): ImageData {
  const from = document.createElement('canvas')
  from.width = image.width
  from.height = image.height
  from.getContext('2d')!.putImageData(image, 0, 0)

  const to = document.createElement('canvas')
  to.width = image.width * factor
  to.height = image.height * factor
  const context = to.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, 0, 0, to.width, to.height)

  return context.getImageData(0, 0, to.width, to.height)
}

/** Runs one AI model over the pixels, downloading it the first time, and reports progress in words. */
async function runModel(
  restorer: ImageRestorer,
  modelId: string,
  action: string,
  pixels: ImageData,
  context: JobContext,
  outScale = 1,
): Promise<ImageData> {
  await restorer.load(modelId, {
    signal: context.signal,
    onProgress: (fraction) => {
      filterStage.value = fraction < 1 ? `Downloading the model (first time only): ${Math.round(fraction * 100)}%` : 'Starting the model…'
    },
  })

  return restorer.restorePixels(pixels, {
    outScale,
    signal: context.signal,
    onProgress: (fraction) => (filterStage.value = `${action}: ${Math.round(fraction * 100)}%`),
  })
}

async function applySuperZoom(name: string, current: Pick<ImageEditor, 'filterArea' | 'readPixels'>): Promise<void> {
  const settings = { ...superZoom }

  await filterJob.run(async (context) => {
    await new Promise((resolve) => setTimeout(resolve))

    try {
      const box = current.filterArea()
      const megapixels = (box.width * box.height * settings.zoom ** 2) / 1_000_000

      if (megapixels > 60) {
        throw new Error(
          `That would make a ${Math.round(megapixels)}-megapixel image, which is too large. Select a smaller area first, or choose a lower zoom.`,
        )
      }

      let pixels = current.readPixels('composite', box)

      if (settings.noise > 0) {
        filterStage.value = 'Reducing noise…'
        pixels = await runFilter(pixels, noiseSpec(settings.noise), context.signal)
      }

      if (settings.removeArtifacts) {
        pixels = await runModel((artifactRemover ??= new ImageRestorer()), 'denoise', 'Removing JPEG artifacts', pixels, context)
      }

      if (settings.enhance) {
        pixels = await runModel((enlarger ??= new ImageRestorer()), 'sharpen', 'Adding detail', pixels, context, settings.zoom)
      } else if (settings.zoom > 1) {
        filterStage.value = 'Enlarging…'
        pixels = resizePixels(pixels, settings.zoom)
      }

      if (settings.sharpen > 0) {
        filterStage.value = 'Sharpening…'
        pixels = await runFilter(pixels, sharpenSpec(settings.sharpen, settings.zoom), context.signal)
      }

      const canvas = document.createElement('canvas')
      canvas.width = pixels.width
      canvas.height = pixels.height
      canvas.getContext('2d')!.putImageData(pixels, 0, 0)
      addDocument(exportFileName(name, `super-zoom-${settings.zoom}x`, 'png'), 'image/png', canvas)
    } finally {
      filterStage.value = null
    }

    return true as const
  })
}
</script>

<template>
  <ToolShell :tool="props.tool" wide>
    <DropZone
      v-if="docs.length === 0"
      :accept="props.tool.accepts"
      multiple
      hint="JPEG, PNG, WebP, GIF, BMP, AVIF or Photoshop (PSD). Open several to work on them in tabs."
      @files="openFiles"
      @rejected="loadError = $event"
    />
    <ErrorNote v-if="loadError" :message="loadError" />

    <div v-show="docs.length > 0" class="flex min-h-0 flex-1 flex-col gap-2">
      <div class="flex items-end gap-1 border-b border-line">
        <div role="tablist" aria-label="Open images" class="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          <div
            v-for="doc in docs"
            :key="doc.id"
            class="flex shrink-0 items-center rounded-t-lg border border-b-0 text-sm"
            :class="doc.id === activeId ? 'border-line bg-panel text-ink' : 'border-transparent text-muted hover:bg-panel/60 hover:text-ink'"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="doc.id === activeId"
              class="max-w-52 truncate rounded-tl-lg py-2 pl-3 pr-1 focus-visible:outline-2 focus-visible:outline-accent"
              :class="{ 'font-medium': doc.id === activeId }"
              :title="doc.name"
              @click="activate(doc.id)"
            >
              {{ doc.name }}<span v-if="doc.state?.canUndo" aria-label="has changes" title="Has changes"> •</span>
            </button>
            <button type="button" class="icon-button !size-7" :aria-label="`Close ${doc.name}`" title="Close" @click="closeDocument(doc.id)">
              <X class="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <button type="button" class="icon-button mb-1" aria-label="Open more images" title="Open more images" @click="browse">
          <Plus class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2">
        <p class="mr-auto min-w-0 truncate text-sm text-ink" :title="source?.name">
          <span class="font-medium">{{ source?.name }}</span>
          <span v-if="state" class="ml-2 text-xs text-muted">{{ state.size.width }} × {{ state.size.height }} px</span>
        </p>
        <button type="button" class="icon-button" aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" :disabled="!state?.canUndo" @click="editor?.undo()">
          <Undo2 class="size-4" aria-hidden="true" />
        </button>
        <button type="button" class="icon-button" aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)" :disabled="!state?.canRedo" @click="editor?.redo()">
          <Redo2 class="size-4" aria-hidden="true" />
        </button>
        <span class="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <button type="button" class="icon-button" aria-label="Zoom out (Ctrl+minus)" title="Zoom out (Ctrl+minus)" @click="editor?.zoomBy(0.8)">
          <ZoomOut class="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="h-8 w-14 rounded-md text-center text-xs tabular-nums text-muted hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          aria-label="Zoom level. Click to show the image at its real size."
          title="Show at real size, 100% (Ctrl+1)"
          @click="editor?.zoomTo(1)"
        >
          {{ Math.round((state?.zoom ?? 1) * 100) }}%
        </button>
        <button type="button" class="icon-button" aria-label="Zoom in (Ctrl+plus)" title="Zoom in (Ctrl+plus)" @click="editor?.zoomBy(1.25)">
          <ZoomIn class="size-4" aria-hidden="true" />
        </button>
        <button type="button" class="icon-button" aria-label="Fit to window (Ctrl+0)" title="Fit to window (Ctrl+0)" @click="editor?.zoomToFit()">
          <Maximize class="size-4" aria-hidden="true" />
        </button>
        <template v-if="state?.selection.active">
          <span class="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          <BaseButton variant="ghost" title="Deselect (Ctrl+D)" @click="editor?.deselect()">Deselect</BaseButton>
        </template>
        <span class="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <BaseButton :variant="filterOpen ? 'secondary' : 'ghost'" :aria-pressed="filterOpen" @click="filterOpen = !filterOpen">
          <SlidersHorizontal class="size-4" aria-hidden="true" />
          Filters
        </BaseButton>
      </div>

      <div class="grid min-h-0 flex-1 gap-2 overflow-y-auto lg:grid-cols-[auto_minmax(0,1fr)_18rem] lg:overflow-visible">
        <div role="toolbar" aria-label="Editor tools" aria-orientation="vertical" class="flex flex-wrap content-start gap-0.5 self-start rounded-xl border border-line bg-panel p-1 lg:grid lg:grid-cols-2">
          <button
            v-for="button in toolButtons"
            :key="button.id"
            type="button"
            class="flex size-9 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-accent"
            :class="state?.tool === button.id ? 'bg-accent text-accent-ink' : 'text-muted hover:bg-raised hover:text-ink'"
            :aria-label="`${button.label} (${button.key})`"
            :data-tip="`${button.label} (${button.key})`"
            :aria-pressed="state?.tool === button.id"
            @click="editor?.setTool(button.id)"
          >
            <component :is="button.icon" class="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div ref="stage" class="checkerboard h-[55vh] min-h-64 overflow-hidden rounded-xl border border-line lg:h-auto lg:min-h-0" @wheel.prevent="onWheel">
          <div v-for="doc in docs" v-show="doc.id === activeId" :key="doc.id" class="size-full">
            <canvas :ref="(element) => attachCanvas(doc.id, element)" />
          </div>
        </div>

        <div class="flex min-h-0 flex-col gap-2 lg:overflow-y-auto lg:pr-0.5">
          <section v-if="filterOpen && state" class="flex flex-col gap-3 rounded-xl border border-accent/40 bg-panel p-4">
            <div class="flex items-center justify-between">
              <h2 class="text-[13px] font-semibold text-ink">Filter</h2>
              <button type="button" class="icon-button !size-7" aria-label="Close filters" title="Close" @click="filterOpen = false">
                <X class="size-3.5" aria-hidden="true" />
              </button>
            </div>

            <label class="flex flex-col gap-1 text-xs font-medium text-muted">
              Filter
              <select v-model="filterKind" class="field">
                <optgroup v-for="group in filterGroups" :key="group.label" :label="group.label">
                  <option v-for="filter in group.filters" :key="filter.kind" :value="filter.kind">{{ filter.label }}</option>
                </optgroup>
              </select>
            </label>

            <div class="checkerboard flex justify-center overflow-hidden rounded-md border border-line">
              <canvas ref="previewCanvas" class="max-h-44 max-w-full" aria-label="Preview of the filter" />
            </div>

            <RangeField
              v-if="['box', 'gaussian', 'lens', 'shape', 'smart', 'surface', 'unsharp'].includes(filterKind)"
              label="Radius"
              unit="px"
              :min="1"
              :max="filterKind === 'lens' || filterKind === 'shape' ? 80 : 250"
              :value="Math.min(filterSettings.radius, filterKind === 'lens' || filterKind === 'shape' ? 80 : 250)"
              @change="filterSettings.radius = $event"
            />
            <label v-if="filterKind === 'shape'" class="flex flex-col gap-1 text-xs font-medium text-muted">
              Shape
              <select v-model="filterSettings.shape" class="field">
                <option value="diamond">Diamond</option>
                <option value="triangle">Triangle</option>
                <option value="hexagon">Hexagon</option>
              </select>
            </label>
            <RangeField
              v-if="filterKind === 'smart' || filterKind === 'surface'"
              label="Threshold"
              :min="1"
              :max="100"
              :value="filterSettings.threshold"
              @change="filterSettings.threshold = $event"
            />
            <template v-if="filterKind === 'motion'">
              <RangeField label="Angle" unit="°" :min="-90" :max="90" :value="filterSettings.angle" @change="filterSettings.angle = $event" />
              <RangeField label="Distance" unit="px" :min="1" :max="500" :value="filterSettings.distance" @change="filterSettings.distance = $event" />
            </template>
            <template v-if="filterKind === 'radial'">
              <label class="flex flex-col gap-1 text-xs font-medium text-muted">
                Method
                <select v-model="filterSettings.mode" class="field">
                  <option value="zoom">Zoom</option>
                  <option value="spin">Spin</option>
                </select>
              </label>
              <RangeField label="Amount" :min="1" :max="100" :value="filterSettings.amount" @change="filterSettings.amount = $event" />
            </template>
            <RangeField
              v-if="filterKind === 'unsharp'"
              label="Amount"
              unit="%"
              :min="1"
              :max="300"
              :value="filterSettings.sharpenAmount"
              @change="filterSettings.sharpenAmount = $event"
            />
            <template v-if="filterKind === 'superzoom'">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-medium text-muted">Zoom image ({{ superZoom.zoom }}x)</span>
                <span class="flex gap-1">
                  <button type="button" class="icon-button border border-line" aria-label="Zoom image more" title="Zoom more" :disabled="superZoom.zoom === 4" @click="stepZoom(1)">
                    <Plus class="size-4" aria-hidden="true" />
                  </button>
                  <button type="button" class="icon-button border border-line" aria-label="Zoom image less" title="Zoom less" :disabled="superZoom.zoom === 1" @click="stepZoom(-1)">
                    <Minus class="size-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
              <p class="text-xs text-muted">
                <template v-if="state.selection.active">The selected area will be enlarged {{ superZoom.zoom }}×.</template>
                <template v-else>Result: {{ state.size.width * superZoom.zoom }} × {{ state.size.height * superZoom.zoom }} px.</template>
              </p>
              <label class="flex items-start gap-2 text-sm text-ink">
                <input v-model="superZoom.enhance" type="checkbox" class="mt-1 accent-accent" />
                <span>
                  Enhance image details
                  <span class="block text-xs text-muted">Uses an AI model (5 MB, downloaded once) to add detail while enlarging.</span>
                </span>
              </label>
              <label class="flex items-start gap-2 text-sm text-ink">
                <input v-model="superZoom.removeArtifacts" type="checkbox" class="mt-1 accent-accent" />
                <span>
                  Remove JPEG artifacts
                  <span class="block text-xs text-muted">Uses a second AI model (73 MB, downloaded once). Slower.</span>
                </span>
              </label>
              <RangeField label="Noise reduction" :min="0" :max="100" :value="superZoom.noise" @change="superZoom.noise = $event" />
              <RangeField label="Sharpen" :min="0" :max="100" :value="superZoom.sharpen" @change="superZoom.sharpen = $event" />
            </template>
            <template v-if="filterKind === 'skin'">
              <RangeField label="Blur" :min="0" :max="100" :value="filterSettings.blur" @change="filterSettings.blur = $event" />
              <RangeField label="Smoothness" :min="-50" :max="50" :value="filterSettings.smoothness" @change="filterSettings.smoothness = $event" />
              <p class="text-xs leading-relaxed text-muted">
                Softens skin-coloured areas and keeps edges such as eyes, lips and hair. For the best result, select the face
                with the lasso first.
              </p>
            </template>

            <p class="text-xs text-muted">
              Applies to {{ state.selection.active ? 'the selected area' : 'the whole image' }}.
              <template v-if="filterKind === 'superzoom'">The result opens as a new document.</template>
            </p>
            <p v-if="filterStage" class="text-xs font-medium text-ink" role="status">{{ filterStage }}</p>

            <label v-if="filterKind !== 'superzoom'" class="flex flex-col gap-1 text-xs font-medium text-muted">
              Output
              <select v-model="filterOutput" class="field">
                <option v-for="option in filterOutputs" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>

            <ErrorNote v-if="filterJob.error.value" :message="filterJob.error.value" />
            <div class="flex flex-wrap gap-2">
              <BaseButton variant="primary" :disabled="filterJob.status.value === 'running'" @click="applyFilterToDocument">
                {{ filterJob.status.value === 'running' ? 'Applying…' : 'Apply' }}
              </BaseButton>
              <BaseButton v-if="filterJob.status.value === 'running'" variant="ghost" @click="filterJob.cancel">Cancel</BaseButton>
            </div>
          </section>

          <section v-if="state && state.panel !== 'none'" class="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4">
            <template v-if="state.panel === 'crop'">
              <h2 class="text-[13px] font-semibold text-ink">Crop</h2>
              <RangeField
                label="Straighten"
                unit="°"
                :min="-45"
                :max="45"
                :step="0.5"
                :value="straighten"
                @change="previewStraighten"
                @commit="applyStraighten"
              />
              <p class="-mt-1 text-xs text-muted">Drag to preview. The image is turned when you let go, and the slider returns to 0.</p>
              <div>
                <p class="mb-1.5 text-xs font-medium text-muted">Rotate and flip</p>
                <div class="grid grid-cols-4 gap-1">
                  <BaseButton aria-label="Rotate left" title="Rotate left" @click="editor?.rotateDocument('left')">
                    <RotateCcw class="size-4" aria-hidden="true" />
                  </BaseButton>
                  <BaseButton aria-label="Rotate right" title="Rotate right" @click="editor?.rotateDocument('right')">
                    <RotateCw class="size-4" aria-hidden="true" />
                  </BaseButton>
                  <BaseButton aria-label="Flip horizontally" title="Flip horizontally" @click="editor?.flipDocument('horizontal')">
                    <FlipHorizontal class="size-4" aria-hidden="true" />
                  </BaseButton>
                  <BaseButton aria-label="Flip vertically" title="Flip vertically" @click="editor?.flipDocument('vertical')">
                    <FlipVertical class="size-4" aria-hidden="true" />
                  </BaseButton>
                </div>
              </div>
              <div>
                <p class="mb-1.5 text-xs font-medium text-muted">Aspect ratio</p>
                <AspectRatioPicker
                  :model-value="cropRatio"
                  :original-aspect="state.size.width / state.size.height"
                  @update:model-value="(cropRatio = $event), onCropRatio()"
                />
              </div>
              <p v-if="state.cropFrame" class="text-xs text-muted">
                Selected area: <span class="tabular-nums text-ink">{{ state.cropFrame.width }} × {{ state.cropFrame.height }} px</span>
              </p>
              <p class="text-xs text-muted">Layers and the full photo are kept, so you can change the crop later.</p>
              <div class="flex flex-wrap gap-2">
                <BaseButton variant="primary" @click="editor?.applyCrop()">Apply crop</BaseButton>
                <BaseButton variant="ghost" @click="editor?.cancelCrop()">Cancel</BaseButton>
              </div>
            </template>

            <template v-else-if="state.panel === 'marquee' || state.panel === 'lasso'">
              <h2 class="text-[13px] font-semibold text-ink">
                {{ state.panel === 'marquee' ? 'Marquee' : 'Lasso' }}
              </h2>
              <label v-if="state.panel === 'marquee'" class="flex flex-col gap-1 text-xs font-medium text-muted">
                Shape
                <select
                  class="field"
                  :value="state.selection.marqueeShape"
                  @change="editor?.setSelectionOptions({ marqueeShape: textFrom($event) as 'rectangle' | 'ellipse' })"
                >
                  <option value="rectangle">Rectangle</option>
                  <option value="ellipse">Ellipse</option>
                </select>
              </label>
              <label v-else class="flex flex-col gap-1 text-xs font-medium text-muted">
                Style
                <select
                  class="field"
                  :value="state.selection.lassoKind"
                  @change="editor?.setSelectionOptions({ lassoKind: textFrom($event) as 'freehand' | 'polygon' })"
                >
                  <option value="freehand">Freehand</option>
                  <option value="polygon">Straight lines</option>
                </select>
              </label>

              <div role="group" aria-label="How a new shape changes the selection" class="grid grid-cols-4 gap-1">
                <button
                  v-for="mode in selectionModes"
                  :key="mode.value"
                  type="button"
                  class="rounded-md border px-1 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-accent"
                  :class="
                    state.selection.mode === mode.value
                      ? 'border-accent bg-accent/10 font-medium text-accent'
                      : 'border-line text-muted hover:bg-raised hover:text-ink'
                  "
                  :title="mode.hint"
                  :aria-pressed="state.selection.mode === mode.value"
                  @click="editor?.setSelectionOptions({ mode: mode.value })"
                >
                  {{ mode.label }}
                </button>
              </div>

              <RangeField label="Feather" unit="px" :min="0" :max="100" :value="state.selection.feather" @change="editor?.setSelectionOptions({ feather: $event })" />

              <p class="text-xs text-muted">
                <template v-if="state.selection.drawingPolygon">Click to add corners. Double-click or press Enter to finish, Esc to cancel.</template>
                <template v-else-if="state.panel === 'marquee'">Drag on the image to select an area.</template>
                <template v-else-if="state.selection.lassoKind === 'polygon'">Click on the image to start, then click each corner.</template>
                <template v-else>Draw around the area you want to select.</template>
              </p>

              <div class="flex flex-wrap gap-2">
                <BaseButton title="Select all (Ctrl+A)" @click="editor?.selectAll()">All</BaseButton>
                <BaseButton :disabled="!state.selection.active" title="Invert (Ctrl+Shift+I)" @click="editor?.invertSelection()">Invert</BaseButton>
                <BaseButton :disabled="!state.selection.active" title="Deselect (Ctrl+D)" @click="editor?.deselect()">Deselect</BaseButton>
              </div>

              <template v-if="state.selection.active">
                <h3 class="mt-1 border-t border-line pt-3 text-[13px] font-semibold text-ink">Selected area</h3>
                <RangeField label="Blur strength" :min="1" :max="100" :value="blurStrength" @change="(blurStrength = $event)" />
                <BaseButton @click="editor?.blurSelection(blurStrength)">Blur</BaseButton>
                <div class="flex items-center gap-2">
                  <BaseButton class="flex-1" @click="editor?.fillSelection(fillColor)">Fill with colour</BaseButton>
                  <ColorPicker v-model="fillColor" label="Fill colour" />
                </div>
                <div class="flex flex-wrap gap-2">
                  <BaseButton class="flex-1" title="Erase (Delete)" @click="editor?.eraseSelection()">Erase</BaseButton>
                  <BaseButton class="flex-1" @click="editor?.copySelection()">Copy to layer</BaseButton>
                </div>
                <p class="text-xs text-muted">Brush strokes and shapes you draw now stay inside the selection.</p>
              </template>
            </template>

            <template v-else-if="state.panel === 'zoom'">
              <h2 class="text-[13px] font-semibold text-ink">Zoom</h2>
              <div role="group" aria-label="Zoom direction" class="grid grid-cols-2 gap-1">
                <button
                  v-for="mode in zoomModes"
                  :key="mode.value"
                  type="button"
                  class="rounded-md border px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-accent"
                  :class="
                    state.options.zoom.mode === mode.value
                      ? 'border-accent bg-accent/10 font-medium text-accent'
                      : 'border-line text-muted hover:bg-raised hover:text-ink'
                  "
                  :aria-pressed="state.options.zoom.mode === mode.value"
                  @click="editor?.setToolOptions('zoom', { mode: mode.value })"
                >
                  {{ mode.label }}
                </button>
              </div>
              <p class="text-xs text-muted">
                Click the image to zoom {{ state.options.zoom.mode === 'in' ? 'in' : 'out' }} at that spot. Hold Alt and click to zoom
                the other way.
                <template v-if="state.options.zoom.mode === 'in'">Drag a box to zoom straight in on that area.</template>
              </p>
              <div class="flex flex-wrap gap-2">
                <BaseButton @click="editor?.zoomToFit()">Fit to window</BaseButton>
                <BaseButton @click="editor?.zoomTo(1)">Real size (100%)</BaseButton>
              </div>
              <p class="text-xs tabular-nums text-muted">Current zoom: <span class="text-ink">{{ Math.round(state.zoom * 100) }}%</span></p>
            </template>

            <template v-else-if="state.panel === 'eyedropper'">
              <h2 class="text-[13px] font-semibold text-ink">Eye dropper</h2>
              <p class="text-xs text-muted">Click anywhere on the image to pick up its colour. It becomes the brush and pencil colour.</p>
              <template v-if="state.picked">
                <p class="flex items-center gap-2 text-sm text-ink">
                  <span class="size-7 rounded border border-line" :style="{ background: state.picked }" aria-hidden="true" />
                  <span class="font-mono text-xs uppercase">{{ state.picked }}</span>
                </p>
                <p class="text-xs font-medium text-muted">Also use it for</p>
                <div class="flex flex-wrap gap-2">
                  <BaseButton @click="editor?.setText({ color: state.picked })">Text</BaseButton>
                  <BaseButton @click="editor?.setShape({ stroke: state.picked })">Shape outline</BaseButton>
                  <BaseButton @click="editor?.setShape({ fill: state.picked, filled: true })">Shape fill</BaseButton>
                  <BaseButton @click="editor?.setToolOptions('gradient', { from: state.picked })">Gradient start</BaseButton>
                </div>
              </template>
            </template>

            <template v-else-if="state.panel === 'pencil'">
              <h2 class="text-[13px] font-semibold text-ink">Pencil</h2>
              <label class="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                Colour
                <ColorPicker label="Colour" :model-value="state.brush.color" @update:model-value="editor?.setBrush({ color: $event })" />
              </label>
              <RangeField label="Size" unit="px" :min="1" :max="40" :value="state.options.pencil.size" @change="editor?.setToolOptions('pencil', { size: $event })" />
              <p class="text-xs text-muted">Draws thin, hard-edged lines that follow the pointer exactly.</p>
            </template>

            <template v-else-if="state.panel === 'eraser'">
              <h2 class="text-[13px] font-semibold text-ink">Eraser</h2>
              <RangeField label="Size" unit="px" :min="2" :max="500" :value="state.options.eraser.size" @change="editor?.setToolOptions('eraser', { size: $event })" />
              <RangeField label="Hardness" :min="0" :max="100" :value="state.options.eraser.hardness" @change="editor?.setToolOptions('eraser', { hardness: $event })" />
              <p class="text-xs text-muted">Erases through the photo and every layer below the stroke. Save as PNG or WebP to keep the transparency.</p>
            </template>

            <template v-else-if="state.panel === 'bgeraser'">
              <h2 class="text-[13px] font-semibold text-ink">Background eraser</h2>
              <RangeField label="Size" unit="px" :min="4" :max="500" :value="state.options.bgeraser.size" @change="editor?.setToolOptions('bgeraser', { size: $event })" />
              <RangeField label="Tolerance" :min="1" :max="100" :value="state.options.bgeraser.tolerance" @change="editor?.setToolOptions('bgeraser', { tolerance: $event })" />
              <p class="text-xs text-muted">
                Keep the centre of the brush on the background and drag along the subject's edge. Colours similar to the one under
                the centre are erased; the result appears when you release.
              </p>
            </template>

            <template v-else-if="state.panel === 'gradient'">
              <h2 class="text-[13px] font-semibold text-ink">Gradient</h2>
              <label class="flex flex-col gap-1 text-xs font-medium text-muted">
                Style
                <select
                  class="field"
                  :value="state.options.gradient.kind"
                  @change="editor?.setToolOptions('gradient', { kind: textFrom($event) as 'linear' | 'radial' })"
                >
                  <option value="linear">Straight (linear)</option>
                  <option value="radial">Circular (radial)</option>
                </select>
              </label>
              <div class="flex gap-3">
                <label class="flex flex-1 items-center justify-between gap-2 text-xs font-medium text-muted">
                  Start
                  <ColorPicker label="Gradient start colour" :model-value="state.options.gradient.from" @update:model-value="editor?.setToolOptions('gradient', { from: $event })" />
                </label>
                <label class="flex flex-1 items-center justify-between gap-2 text-xs font-medium text-muted">
                  End
                  <ColorPicker label="Gradient end colour" :model-value="state.options.gradient.to" @update:model-value="editor?.setToolOptions('gradient', { to: $event })" />
                </label>
              </div>
              <RangeField label="Opacity" :min="5" :max="100" :value="state.options.gradient.opacity" @change="editor?.setToolOptions('gradient', { opacity: $event })" />
              <p class="text-xs text-muted">Drag on the image from where the start colour should be to where the end colour should be. It fills the selection, or the whole image if nothing is selected.</p>
            </template>

            <template v-else-if="state.panel === 'burn'">
              <h2 class="text-[13px] font-semibold text-ink">Burn and dodge</h2>
              <div role="group" aria-label="Effect" class="grid grid-cols-2 gap-1">
                <button
                  v-for="mode in toneModes"
                  :key="mode.value"
                  type="button"
                  class="rounded-md border px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-accent"
                  :class="
                    state.options.tone.mode === mode.value
                      ? 'border-accent bg-accent/10 font-medium text-accent'
                      : 'border-line text-muted hover:bg-raised hover:text-ink'
                  "
                  :aria-pressed="state.options.tone.mode === mode.value"
                  @click="editor?.setToolOptions('tone', { mode: mode.value })"
                >
                  {{ mode.label }}
                </button>
              </div>
              <RangeField label="Size" unit="px" :min="4" :max="500" :value="state.options.tone.size" @change="editor?.setToolOptions('tone', { size: $event })" />
              <RangeField label="Strength" :min="1" :max="100" :value="state.options.tone.strength" @change="editor?.setToolOptions('tone', { strength: $event })" />
              <p class="text-xs text-muted">Paint over an area to make it darker (burn) or lighter (dodge).</p>
            </template>

            <template v-else-if="state.panel === 'clone'">
              <h2 class="text-[13px] font-semibold text-ink">Clone stamp</h2>
              <RangeField label="Size" unit="px" :min="4" :max="500" :value="state.options.clone.size" @change="editor?.setToolOptions('clone', { size: $event })" />
              <RangeField label="Hardness" :min="0" :max="100" :value="state.options.clone.hardness" @change="editor?.setToolOptions('clone', { hardness: $event })" />
              <p class="text-xs text-muted">
                <template v-if="state.cloneSource">Paint to copy from the marked spot. Hold Alt and click to choose a different spot.</template>
                <template v-else>First hold Alt and click the area you want to copy from. Then paint where it should go.</template>
              </p>
            </template>

            <template v-else-if="state.panel === 'heal'">
              <h2 class="text-[13px] font-semibold text-ink">Spot healing</h2>
              <RangeField label="Size" unit="px" :min="4" :max="300" :value="state.options.heal.size" @change="editor?.setToolOptions('heal', { size: $event })" />
              <p class="text-xs text-muted">
                Click or paint over a small blemish. It is covered with matching pixels from nearby when you release. Works best on
                small spots in even areas such as skin, sky or walls.
              </p>
            </template>

            <template v-else-if="state.panel === 'redeye'">
              <h2 class="text-[13px] font-semibold text-ink">Red eye</h2>
              <RangeField label="Size" unit="px" :min="6" :max="400" :value="state.options.redeye.size" @change="editor?.setToolOptions('redeye', { size: $event })" />
              <p class="text-xs text-muted">Click the red part of an eye, or drag an oval around it.</p>
            </template>

            <template v-else-if="state.panel === 'brush'">
              <h2 class="text-[13px] font-semibold text-ink">Brush</h2>
              <label class="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                Colour
                <ColorPicker label="Brush colour" :opacity="state.brush.opacity" :model-value="state.brush.color" @update:opacity="editor?.setBrush({ opacity: $event })" @update:model-value="editor?.setBrush({ color: $event })" />
              </label>
              <RangeField label="Size" unit="px" :min="1" :max="300" :value="state.brush.size" @change="editor?.setBrush({ size: $event })" />
              <RangeField label="Hardness" :min="0" :max="100" :value="state.brush.hardness" @change="editor?.setBrush({ hardness: $event })" />
              <RangeField label="Opacity" :min="5" :max="100" :value="state.brush.opacity" @change="editor?.setBrush({ opacity: $event })" />
            </template>

            <template v-else-if="state.panel === 'type'">
              <h2 class="text-[13px] font-semibold text-ink">Text</h2>
              <p v-if="state.tool === 'type'" class="text-xs text-muted">Click on the image to add text.</p>
              <label class="flex flex-col gap-1 text-xs font-medium text-muted">
                Font
                <select class="field" :value="state.text.fontFamily" @change="onFont">
                  <option v-if="fontMissing(state.text.fontFamily)" :value="state.text.fontFamily">{{ state.text.fontFamily }}</option>
                  <optgroup v-for="group in fontGroups" :key="group.label" :label="group.label">
                    <option v-for="font in group.fonts" :key="font" :value="font">{{ font }}</option>
                  </optgroup>
                </select>
              </label>
              <ErrorNote v-if="fontError" :message="fontError" />
              <p class="text-xs text-muted">
                More fonts, including your own, can be turned on in Settings.
              </p>
              <RangeField label="Size" unit="px" :min="8" :max="600" :value="state.text.fontSize" @change="editor?.setText({ fontSize: $event })" />
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  class="icon-button"
                  :class="{ 'bg-accent/10 !text-accent': state.text.bold }"
                  aria-label="Bold"
                  title="Bold"
                  :aria-pressed="state.text.bold"
                  @click="editor?.setText({ bold: !state.text.bold })"
                >
                  <Bold class="size-4" aria-hidden="true" />
                </button>
                <span class="mx-1 h-5 w-px bg-line" aria-hidden="true" />
                <button
                  v-for="alignment in alignments"
                  :key="alignment.value"
                  type="button"
                  class="icon-button"
                  :class="{ 'bg-accent/10 !text-accent': state.text.align === alignment.value }"
                  :aria-label="alignment.label"
                  :title="alignment.label"
                  :aria-pressed="state.text.align === alignment.value"
                  @click="editor?.setText({ align: alignment.value })"
                >
                  <component :is="alignment.icon" class="size-4" aria-hidden="true" />
                </button>
                <label class="ml-auto flex items-center gap-2 text-xs font-medium text-muted">
                  Colour
                  <ColorPicker label="Text colour" :opacity="state.text.opacity" :model-value="state.text.color" @update:opacity="editor?.setText({ opacity: $event })" @update:model-value="editor?.setText({ color: $event })" />
                </label>
              </div>
              <RangeField label="Opacity" :min="5" :max="100" :value="state.text.opacity" @change="editor?.setText({ opacity: $event })" />
              <p v-if="state.tool === 'select'" class="text-xs text-muted">Double-click the text to edit its words.</p>
            </template>

            <template v-else-if="state.panel === 'shape'">
              <h2 class="text-[13px] font-semibold text-ink">Shape</h2>
              <template v-if="state.tool === 'shape'">
                <label class="flex flex-col gap-1 text-xs font-medium text-muted">
                  Shape
                  <select class="field" :value="state.shape.kind" @change="editor?.setShape({ kind: textFrom($event) as ShapeKind })">
                    <option v-for="kind in shapeKinds" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
                  </select>
                </label>
                <RangeField v-if="state.shape.kind === 'polygon'" label="Corners" :min="3" :max="12" :value="state.shape.sides" @change="editor?.setShape({ sides: $event })" />
                <p class="text-xs text-muted">Drag on the image to draw.</p>
              </template>
              <label class="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                Outline colour
                <ColorPicker label="Outline colour" :model-value="state.shape.stroke" @update:model-value="editor?.setShape({ stroke: $event })" />
              </label>
              <RangeField label="Outline width" unit="px" :min="0" :max="100" :value="state.shape.strokeWidth" @change="editor?.setShape({ strokeWidth: $event })" />
              <template v-if="state.shape.kind !== 'line' && state.shape.kind !== 'arrow'">
                <label class="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" class="accent-accent" :checked="state.shape.filled" @change="editor?.setShape({ filled: !state.shape.filled })" />
                  Fill the shape
                </label>
                <label v-if="state.shape.filled" class="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                  Fill colour
                  <ColorPicker label="Fill colour" :model-value="state.shape.fill" @update:model-value="editor?.setShape({ fill: $event })" />
                </label>
              </template>
              <RangeField label="Opacity" :min="5" :max="100" :value="state.shape.opacity" @change="editor?.setShape({ opacity: $event })" />
            </template>
          </section>

          <p v-if="state?.notice" role="status" class="rounded-md border border-line bg-panel px-3 py-2 text-xs text-ink">{{ state.notice }}</p>

          <section class="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
            <h2 class="text-[13px] font-semibold text-ink">Layers</h2>
            <ul class="flex max-h-52 flex-col gap-0.5 overflow-y-auto">
              <li
                v-for="(layer, index) in state?.layers ?? []"
                :key="layer.id"
                class="flex items-center gap-0.5 rounded-md pl-1"
                :class="layer.selected ? 'bg-accent/10' : ''"
              >
                <button
                  type="button"
                  class="min-w-0 flex-1 truncate rounded px-1.5 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-accent"
                  :class="layer.visible ? 'text-ink' : 'text-muted line-through'"
                  :title="layer.name"
                  @click="editor?.selectLayer(layer.id)"
                >
                  {{ layer.name }}
                </button>
                <button type="button" class="icon-button !size-7" :disabled="index === 0" :aria-label="`Move ${layer.name} up`" title="Move up" @click="editor?.moveLayer(layer.id, 'up')">
                  <ArrowUp class="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="icon-button !size-7"
                  :disabled="index === (state?.layers.length ?? 0) - 1"
                  :aria-label="`Move ${layer.name} down`"
                  title="Move down"
                  @click="editor?.moveLayer(layer.id, 'down')"
                >
                  <ArrowDown class="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="icon-button !size-7"
                  :aria-label="layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`"
                  :title="layer.visible ? 'Hide' : 'Show'"
                  @click="editor?.toggleLayer(layer.id)"
                >
                  <component :is="layer.visible ? Eye : EyeOff" class="size-3.5" aria-hidden="true" />
                </button>
                <button type="button" class="icon-button !size-7" :aria-label="`Delete ${layer.name}`" title="Delete" @click="editor?.removeLayer(layer.id)">
                  <Trash2 class="size-3.5" aria-hidden="true" />
                </button>
              </li>
              <li class="flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm text-muted">
                Photo
                <button v-if="state?.hasCrop" type="button" class="text-xs text-accent underline-offset-2 hover:underline" @click="editor?.resetCrop()">
                  Remove crop
                </button>
              </li>
            </ul>
            <div v-if="state?.canMask || state?.canUnmask" class="flex flex-wrap gap-2 border-t border-line pt-2">
              <BaseButton v-if="state.canMask" title="Hide the parts of this layer outside the selection" @click="editor?.maskSelectedLayer()">
                Mask with selection
              </BaseButton>
              <BaseButton v-if="state.canUnmask" variant="ghost" @click="editor?.unmaskSelectedLayer()">Remove mask</BaseButton>
            </div>
          </section>

          <section class="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4">
            <h2 class="text-[13px] font-semibold text-ink">Export</h2>
            <label class="flex flex-col gap-1 text-xs font-medium text-muted">
              Format
              <select v-model="format" class="field">
                <option v-for="option in formats" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <RangeField v-if="format !== 'image/png'" label="Quality" :min="10" :max="100" :value="quality" @change="(quality = $event)" />
            <ErrorNote v-if="job.error.value" :message="job.error.value" />
            <BaseButton variant="primary" :disabled="job.status.value === 'running'" @click="save">
              <Download class="size-4" aria-hidden="true" />
              {{ job.status.value === 'running' ? 'Saving…' : 'Save image' }}
            </BaseButton>
            <p v-if="saved" role="status" class="break-all text-xs text-muted">{{ saved }}</p>
          </section>
        </div>
      </div>

      <footer v-if="state" class="flex h-7 shrink-0 items-center gap-4 rounded-md border border-line bg-panel px-3 text-xs text-muted">
        <span class="font-medium text-ink">{{ toolButtons.find((button) => button.id === state?.tool)?.label }}</span>
        <span class="tabular-nums">{{ state.size.width }} × {{ state.size.height }} px</span>
        <span class="tabular-nums">{{ Math.round(state.zoom * 100) }}%</span>
        <span>{{ state.layers.length }} {{ state.layers.length === 1 ? 'layer' : 'layers' }}</span>
        <span v-if="state.selection.active" class="text-accent">Selection active</span>
        <span class="ml-auto hidden xl:inline">Hold Space and drag to move around. Ctrl + wheel zooms.</span>
      </footer>
    </div>
  </ToolShell>
</template>
