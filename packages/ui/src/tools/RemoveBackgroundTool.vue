<script setup lang="ts">
import { BackgroundRemover, getModel, models, type Backend, type BackendPreference } from '@morphberry/ai-engine'
import { exportFileName, formatBytes, type ToolDefinition } from '@morphberry/core'
import { boxBlur, decodeImage, encodeCanvas, flattenOnWhite, type OutputFormat } from '@morphberry/image-engine'
import { getPlatform, type PickedFile } from '@morphberry/platform'
import { Download, RotateCcw } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import ColorPicker from '../color/ColorPicker.vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import ProgressBar from '../components/ProgressBar.vue'
import RangeField from '../components/RangeField.vue'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'

/** What to do with the background once the subject has been found. */
type Mode = 'blur' | 'remove' | 'replace'

const props = defineProps<{ tool: ToolDefinition }>()

const modes: { value: Mode; label: string; suffix: string }[] = [
  { value: 'blur', label: 'Blur', suffix: 'blurred-background' },
  { value: 'remove', label: 'Remove', suffix: 'no-background' },
  { value: 'replace', label: 'Replace', suffix: 'new-background' },
]

const previewLimit = 1200
const remover = new BackgroundRemover()

const source = shallowRef<PickedFile | null>(null)
const bitmap = shallowRef<ImageBitmap | null>(null)
/** Opaque where the subject is. The brush edits this directly. */
const mask = shallowRef<HTMLCanvasElement | null>(null)
/** Bumped whenever the mask's pixels change, since the canvas object itself stays the same. */
const maskVersion = ref(0)
const loadError = ref<string | null>(null)
const modelId = ref(models[0]!.id)
const mode = ref<Mode>('remove')
const blurAmount = ref(50)
const color = ref('#ffffff')
const brushOn = ref(false)
const brushMarks = ref<'background' | 'subject'>('background')
const brushSize = ref(40)
const format = ref<'image/png' | 'image/jpeg'>('image/png')
const stage = ref<string | null>(null)
const ranOn = ref<Backend | null>(null)
const saved = ref<string | null>(null)

const previewCanvas = ref<HTMLCanvasElement | null>(null)
const thumbnails = ref<HTMLCanvasElement[]>([])
const pointer = shallowRef<{ x: number; y: number } | null>(null)

const detection = useJob<HTMLCanvasElement>()
const saving = useJob<{ name: string; size: number; location?: string } | null>()

/** The mask exactly as the model made it, kept so "Reset background" can undo brush work. */
let detected: HTMLCanvasElement | null = null
let painting = false
let lastPoint: { x: number; y: number } | null = null
let blurCache: { key: string; canvas: HTMLCanvasElement } | null = null

// Diagnostic switch: add ?backend=wasm or ?backend=webgpu to the address to force one.
const requested = new URLSearchParams(globalThis.location?.search ?? '').get('backend')
const backend: BackendPreference = requested === 'wasm' || requested === 'webgpu' ? requested : 'auto'

const model = computed(() => getModel(modelId.value))
const downloadSize = computed(() => {
  const sizes = [model.value.files.webgpu.bytes, model.value.files.wasm.bytes]
  const smallest = Math.min(...sizes)
  const largest = Math.max(...sizes)

  return smallest === largest ? formatBytes(smallest) : `${formatBytes(smallest)} to ${formatBytes(largest)}`
})
// A removed background needs transparency, which JPEG cannot store.
const outputFormat = computed<OutputFormat>(() => (mode.value === 'remove' ? 'image/png' : format.value))

function copyCanvas(from: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas')
  copy.width = from.width
  copy.height = from.height
  copy.getContext('2d')!.drawImage(from, 0, 0)

  return copy
}

/**
 * The picture blurred, for use as a background. It is blurred at a reduced size chosen
 * to suit the blur strength and then stretched back, which is fast and looks the same.
 */
function blurredBackground(image: ImageBitmap, amount: number): HTMLCanvasElement {
  const key = `${image.width}x${image.height}:${amount}`

  if (blurCache?.key === key) {
    return blurCache.canvas
  }

  const longest = Math.max(image.width, image.height)
  const radius = Math.max(1, (amount / 100) * 0.06 * longest)
  const side = Math.min(longest, Math.max(240, Math.min(2000, longest / Math.max(1, radius / 3))))
  const scale = side / longest
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  boxBlur(pixels.data, pixels.width, pixels.height, Math.max(1, radius * scale))
  context.putImageData(pixels, 0, 0)
  blurCache = { key, canvas }

  return canvas
}

/** Draws the finished picture for a mode into a canvas of any size (preview, thumbnail or full size). */
function compose(target: HTMLCanvasElement, as: Mode): void {
  const image = bitmap.value
  const context = target.getContext('2d')!
  const { width, height } = target
  context.clearRect(0, 0, width, height)

  if (!image) {
    return
  }

  context.imageSmoothingQuality = 'high'

  // Until the subject has been found there is nothing to separate, so show the photo as it is.
  if (!mask.value) {
    context.drawImage(image, 0, 0, width, height)

    return
  }

  if (as === 'replace') {
    context.fillStyle = color.value
    context.fillRect(0, 0, width, height)
  } else if (as === 'blur') {
    context.drawImage(blurredBackground(image, blurAmount.value), 0, 0, width, height)
  }

  const subject = document.createElement('canvas')
  subject.width = width
  subject.height = height
  const subjectContext = subject.getContext('2d')!
  subjectContext.imageSmoothingQuality = 'high'
  subjectContext.drawImage(image, 0, 0, width, height)
  subjectContext.globalCompositeOperation = 'destination-in'
  subjectContext.drawImage(mask.value, 0, 0, width, height)
  context.drawImage(subject, 0, 0)
}

function draw(): void {
  const canvas = previewCanvas.value
  const image = bitmap.value

  if (!canvas || !image) {
    return
  }

  const scale = Math.min(1, previewLimit / Math.max(image.width, image.height))
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  compose(canvas, mode.value)

  // The round brush cursor, drawn over the preview.
  if (brushOn.value && pointer.value && mask.value) {
    const context = canvas.getContext('2d')!
    context.beginPath()
    context.arc(pointer.value.x * scale, pointer.value.y * scale, Math.max(1, (brushSize.value * scale) / 2), 0, Math.PI * 2)
    context.lineWidth = 1.5
    context.strokeStyle = '#000000'
    context.stroke()
    context.setLineDash([4, 4])
    context.strokeStyle = '#ffffff'
    context.stroke()
    context.setLineDash([])
  }

  modes.forEach((option, index) => {
    const thumbnail = thumbnails.value[index]

    if (thumbnail) {
      const shrink = 96 / Math.max(image.width, image.height)
      thumbnail.width = Math.max(1, Math.round(image.width * shrink))
      thumbnail.height = Math.max(1, Math.round(image.height * shrink))
      compose(thumbnail, option.value)
    }
  })
}

watch([previewCanvas, bitmap, mask, maskVersion, mode, blurAmount, color, brushOn, pointer], draw, { flush: 'post' })

async function detect(): Promise<void> {
  const image = bitmap.value

  if (!image) {
    return
  }

  ranOn.value = null
  stage.value = 'Preparing the model…'

  const found = await detection.run(async (context) => {
    try {
      const loaded = await remover.load(modelId.value, {
        backend,
        signal: context.signal,
        onProgress: (fraction) => {
          stage.value =
            fraction < 1 ? `Downloading the model (first time only): ${Math.round(fraction * 100)}%` : 'Starting the model…'
          context.progress(fraction * 0.7)
        },
      })

      stage.value = 'Finding the subject…'
      context.progress(0.75)
      const result = await remover.subjectMask(image, context.signal)
      ranOn.value = loaded.backend

      return result
    } finally {
      stage.value = null
    }
  })

  if (found) {
    detected = found
    mask.value = copyCanvas(found)
    maskVersion.value++
  }
}

async function load(files: PickedFile[]): Promise<void> {
  const file = files[0]

  if (!file) {
    return
  }

  reset()

  try {
    bitmap.value = await decodeImage(file.bytes, file.type)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : 'This image could not be opened.'

    return
  }

  source.value = file
  brushSize.value = Math.max(8, Math.round(Math.max(bitmap.value.width, bitmap.value.height) / 25))
  format.value = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  await detect()
}

// A different model means a different cut-out, so the subject is found again.
watch(modelId, () => {
  if (bitmap.value) {
    void detect()
  }
})

/** Converts a pointer position on the preview to picture pixels. */
function picturePoint(event: PointerEvent): { x: number; y: number } {
  const box = previewCanvas.value!.getBoundingClientRect()

  return {
    x: ((event.clientX - box.left) / box.width) * bitmap.value!.width,
    y: ((event.clientY - box.top) / box.height) * bitmap.value!.height,
  }
}

function paint(to: { x: number; y: number }): void {
  const canvas = mask.value

  if (!canvas) {
    return
  }

  const from = lastPoint ?? to
  const context = canvas.getContext('2d')!
  // Marking background removes from the mask; marking subject adds to it.
  context.globalCompositeOperation = brushMarks.value === 'background' ? 'destination-out' : 'source-over'
  context.strokeStyle = '#000000'
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.lineWidth = brushSize.value
  context.beginPath()
  context.moveTo(from.x, from.y)
  context.lineTo(to.x + 0.01, to.y)
  context.stroke()
  context.globalCompositeOperation = 'source-over'
  lastPoint = to
  maskVersion.value++
}

function onPointerDown(event: PointerEvent): void {
  if (!brushOn.value || !mask.value) {
    return
  }

  previewCanvas.value!.setPointerCapture(event.pointerId)
  painting = true
  lastPoint = null
  saved.value = null
  paint(picturePoint(event))
}

function onPointerMove(event: PointerEvent): void {
  if (!brushOn.value || !bitmap.value) {
    return
  }

  pointer.value = picturePoint(event)

  if (painting) {
    paint(pointer.value)
  }
}

function onPointerUp(): void {
  painting = false
  lastPoint = null
}

/** Throws away brush work and settings, going back to what the model found. */
function resetBackground(): void {
  if (detected) {
    mask.value = copyCanvas(detected)
    maskVersion.value++
  }

  mode.value = 'remove'
  blurAmount.value = 50
  color.value = '#ffffff'
  brushOn.value = false
  saved.value = null
}

async function save(): Promise<void> {
  const file = source.value
  const image = bitmap.value

  if (!file || !image || !mask.value) {
    return
  }

  saved.value = null
  const chosen = outputFormat.value
  const suffix = modes.find((option) => option.value === mode.value)!.suffix

  const result = await saving.run(async () => {
    await new Promise((resolve) => setTimeout(resolve))
    let canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    compose(canvas, mode.value)

    if (chosen === 'image/jpeg') {
      canvas = flattenOnWhite(canvas)
    }

    const bytes = await encodeCanvas(canvas, chosen, 0.92)
    const name = exportFileName(file.name, suffix, chosen === 'image/jpeg' ? 'jpg' : 'png')
    const outcome = await (await getPlatform()).saveFile({ name, type: chosen, bytes })

    return outcome.saved ? { name, size: bytes.byteLength, location: outcome.location } : null
  })

  if (result) {
    saved.value = `Saved ${result.location ?? result.name} (${formatBytes(result.size)})`
  }
}

function reset(): void {
  detection.reset()
  saving.reset()
  bitmap.value?.close()
  bitmap.value = null
  source.value = null
  mask.value = null
  detected = null
  blurCache = null
  loadError.value = null
  saved.value = null
  ranOn.value = null
  mode.value = 'remove'
  brushOn.value = false
  pointer.value = null
}

onBeforeUnmount(() => {
  reset()
  remover.dispose()
})
</script>

<template>
  <ToolShell :tool="props.tool">
    <template v-if="!source || !bitmap">
      <DropZone :accept="props.tool.accepts" hint="JPEG, PNG, WebP, GIF, BMP or AVIF" @files="load" @rejected="loadError = $event" />
      <ErrorNote v-if="loadError" :message="loadError" />
    </template>

    <div v-else class="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <figure class="flex min-w-0 flex-col gap-2">
        <div class="checkerboard flex min-h-72 items-center justify-center overflow-hidden rounded-xl border border-line p-4">
          <canvas
            ref="previewCanvas"
            class="max-h-[60vh] max-w-full touch-none"
            :class="brushOn && mask ? 'cursor-none' : ''"
            :aria-label="`Preview of ${source.name}`"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @pointerleave="pointer = null"
          />
        </div>
        <figcaption class="text-xs text-muted">{{ bitmap.width }} × {{ bitmap.height }} px</figcaption>
      </figure>

      <form class="flex flex-col gap-5 rounded-xl border border-line bg-panel p-5" @submit.prevent="save">
        <div>
          <p class="truncate text-sm font-medium text-ink" :title="source.name">{{ source.name }}</p>
          <p class="mt-0.5 text-xs text-muted">{{ formatBytes(source.bytes.byteLength) }}</p>
        </div>

        <div v-if="detection.status.value === 'running'" class="flex flex-col gap-2">
          <p class="text-xs font-medium text-ink" role="status">{{ stage ?? 'Working…' }}</p>
          <div class="flex items-center gap-3">
            <ProgressBar :value="detection.progress.value" label="Finding the subject" />
            <BaseButton variant="ghost" @click="detection.cancel">Cancel</BaseButton>
          </div>
        </div>
        <ErrorNote v-if="detection.error.value" :message="detection.error.value" />
        <BaseButton v-if="!mask && detection.status.value !== 'running'" variant="primary" @click="detect">Find the subject</BaseButton>

        <template v-if="mask">
          <div>
            <p class="mb-2 text-xs font-medium text-muted">Background</p>
            <div role="radiogroup" aria-label="What to do with the background" class="grid grid-cols-3 gap-2">
              <button
                v-for="(option, index) in modes"
                :key="option.value"
                type="button"
                role="radio"
                :aria-checked="mode === option.value"
                class="flex flex-col items-center gap-1.5 rounded-lg border-2 p-1.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                :class="mode === option.value ? 'border-accent font-medium text-accent' : 'border-transparent text-muted hover:border-line hover:text-ink'"
                @click="((mode = option.value), (saved = null))"
              >
                <span class="checkerboard flex aspect-square w-full items-center justify-center overflow-hidden rounded-md">
                  <canvas :ref="(element) => (thumbnails[index] = element as HTMLCanvasElement)" class="max-h-full max-w-full" aria-hidden="true" />
                </span>
                {{ option.label }}
              </button>
            </div>
          </div>

          <RangeField v-if="mode === 'blur'" label="Blur amount" :min="5" :max="100" :value="blurAmount" @change="blurAmount = $event" />
          <label v-if="mode === 'replace'" class="flex items-center justify-between gap-2 text-xs font-medium text-muted">
            Background colour
            <ColorPicker v-model="color" label="Background colour" />
          </label>

          <div class="flex flex-col gap-3 border-t border-line pt-4">
            <label class="flex items-center justify-between gap-2 text-sm text-ink">
              Background brush tool
              <input v-model="brushOn" type="checkbox" role="switch" class="size-4 accent-accent" />
            </label>
            <template v-if="brushOn">
              <div role="radiogroup" aria-label="What the brush marks" class="grid grid-cols-2 gap-1">
                <button
                  v-for="choice in (['background', 'subject'] as const)"
                  :key="choice"
                  type="button"
                  role="radio"
                  :aria-checked="brushMarks === choice"
                  class="rounded-md border px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-accent"
                  :class="brushMarks === choice ? 'border-accent bg-accent/10 font-medium text-accent' : 'border-line text-muted hover:bg-raised hover:text-ink'"
                  @click="brushMarks = choice"
                >
                  {{ choice === 'background' ? 'Mark as background' : 'Mark as subject' }}
                </button>
              </div>
              <RangeField label="Brush size" unit="px" :min="4" :max="400" :value="brushSize" @change="brushSize = $event" />
              <p class="text-xs text-muted">Paint on the picture to correct what counts as background and what counts as the subject.</p>
            </template>
          </div>

          <BaseButton @click="resetBackground">
            <RotateCcw class="size-4" aria-hidden="true" />
            Reset background
          </BaseButton>

          <details class="text-xs text-muted">
            <summary class="cursor-pointer font-medium">Detection model</summary>
            <label class="mt-2 flex flex-col gap-1 font-medium">
              Subject
              <select v-model="modelId" class="field">
                <option v-for="option in models" :key="option.id" :value="option.id">{{ option.label }}</option>
              </select>
            </label>
            <p class="mt-1.5 leading-relaxed">
              {{ model.bestFor }} The model ({{ downloadSize }}) is downloaded once and kept on this device.
              <template v-if="ranOn">It ran on your {{ ranOn === 'webgpu' ? 'graphics card' : 'processor' }}.</template>
            </p>
          </details>

          <label v-if="mode !== 'remove'" class="flex flex-col gap-1 text-xs font-medium text-muted">
            Format
            <select v-model="format" class="field">
              <option value="image/png">PNG</option>
              <option value="image/jpeg">JPEG</option>
            </select>
          </label>
          <p v-else class="text-xs text-muted">Saved as a PNG with a transparent background.</p>

          <ErrorNote v-if="saving.error.value" :message="saving.error.value" />
          <p v-if="saved" class="break-all text-xs text-muted" role="status">{{ saved }}</p>
        </template>

        <div class="mt-auto flex flex-wrap gap-2">
          <BaseButton v-if="mask" variant="primary" :disabled="saving.status.value === 'running'" @click="save">
            <Download class="size-4" aria-hidden="true" />
            {{ saving.status.value === 'running' ? 'Saving…' : 'Save image' }}
          </BaseButton>
          <BaseButton variant="ghost" @click="reset">
            <RotateCcw class="size-4" aria-hidden="true" />
            Start over
          </BaseButton>
        </div>
      </form>
    </div>
  </ToolShell>
</template>
