<script setup lang="ts">
import RangeField from './RangeField.vue'
import { exportFileName, formatBytes, throwIfCancelled, type JobContext, type ToolDefinition } from '@morphberry/core'
import { decodeImage, encodeCanvas, flattenOnWhite, type OutputFormat } from '@morphberry/image-engine'
import { getPlatform, type OutputFile, type PickedFile } from '@morphberry/platform'
import { Download, Pencil, RotateCcw } from 'lucide-vue-next'
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useJob } from '../composables/useJob'
import BaseButton from './BaseButton.vue'
import DropZone from './DropZone.vue'
import ErrorNote from './ErrorNote.vue'
import ProgressBar from './ProgressBar.vue'
import ToolShell from './ToolShell.vue'

/**
 * Shared frame for single-image tools: file loading, format and quality controls,
 * progress, before/after size and saving. The tool supplies the preview, its own
 * controls and a `render` function that returns the finished full-size canvas.
 */
const props = withDefaults(
  defineProps<{
    tool: ToolDefinition
    /** Added to the exported file name, e.g. "cropped". */
    suffix: string
    actionLabel: string
    render: (context: JobContext) => HTMLCanvasElement | Promise<HTMLCanvasElement>
    /** Any change to this value discards the current result. */
    settingsKey: string
    encoder?: (canvas: HTMLCanvasElement, format: OutputFormat, quality: number, context: JobContext) => Promise<Uint8Array>
    defaultQuality?: number
    /** Forces the export format and hides the picker, e.g. PNG for results that need transparency. */
    lockedFormat?: OutputFormat
  }>(),
  { encoder: undefined, defaultQuality: 85, lockedFormat: undefined },
)

const emit = defineEmits<{ loaded: [bitmap: ImageBitmap]; cleared: [] }>()

const formats: { value: OutputFormat; label: string; extension: string }[] = [
  { value: 'image/jpeg', label: 'JPEG', extension: 'jpg' },
  { value: 'image/png', label: 'PNG', extension: 'png' },
  { value: 'image/webp', label: 'WebP', extension: 'webp' },
]

const source = shallowRef<PickedFile | null>(null)
const bitmap = shallowRef<ImageBitmap | null>(null)
const sourceUrl = ref<string | null>(null)
const loadError = ref<string | null>(null)
const format = ref<OutputFormat>('image/png')
const quality = ref(props.defaultQuality)
const output = shallowRef<(OutputFile & { width: number; height: number }) | null>(null)
const outputUrl = ref<string | null>(null)
const savedTo = ref<string | null>(null)

const job = useJob<Uint8Array>()

watch(
  output,
  (result) => {
    if (outputUrl.value) {
      URL.revokeObjectURL(outputUrl.value)
    }

    outputUrl.value = result ? URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: result.type })) : null
    savedTo.value = null
  },
  { flush: 'sync' },
)

watch([() => props.settingsKey, format, quality], () => (output.value = null))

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
  sourceUrl.value = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }))
  format.value =
    props.lockedFormat ?? (formats.some((option) => option.value === file.type) ? (file.type as OutputFormat) : 'image/png')
  emit('loaded', bitmap.value)
}

async function apply(): Promise<void> {
  const file = source.value

  if (!file) {
    return
  }

  let size = { width: 0, height: 0 }
  const chosen = format.value

  const bytes = await job.run(async (context) => {
    // Let the progress bar paint before the pixel work starts.
    await new Promise((resolve) => setTimeout(resolve))
    // The tool's own work fills the first 90% of the bar; encoding takes the rest.
    let canvas = await props.render({
      signal: context.signal,
      progress: (fraction) => context.progress(fraction * 0.9),
    })
    throwIfCancelled(context.signal)
    context.progress(0.9)

    if (chosen === 'image/jpeg') {
      canvas = flattenOnWhite(canvas)
    }

    size = { width: canvas.width, height: canvas.height }

    return props.encoder
      ? props.encoder(canvas, chosen, quality.value / 100, context)
      : encodeCanvas(canvas, chosen, quality.value / 100)
  })

  if (bytes) {
    const extension = formats.find((option) => option.value === chosen)!.extension
    output.value = { name: exportFileName(file.name, props.suffix, extension), type: chosen, bytes, ...size }
  }
}

async function save(): Promise<void> {
  if (!output.value) {
    return
  }

  const result = await (await getPlatform()).saveFile(output.value)
  savedTo.value = result.saved ? (result.location ?? output.value.name) : null
}

function reset(): void {
  job.reset()
  output.value = null
  loadError.value = null

  if (sourceUrl.value) {
    URL.revokeObjectURL(sourceUrl.value)
    sourceUrl.value = null
  }

  if (source.value) {
    source.value = null
    emit('cleared')
  }

  bitmap.value?.close()
  bitmap.value = null
}

onBeforeUnmount(reset)
</script>

<template>
  <ToolShell :tool="tool">
    <template v-if="!source || !bitmap || !sourceUrl">
      <DropZone :accept="tool.accepts" hint="JPEG, PNG, WebP, GIF, BMP or AVIF" @files="load" @rejected="loadError = $event" />
      <ErrorNote v-if="loadError" :message="loadError" />
    </template>

    <div v-else class="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <figure class="flex min-w-0 flex-col gap-2">
        <div class="checkerboard flex min-h-72 items-center justify-center overflow-hidden rounded-xl border border-line p-4">
          <img
            v-if="output && outputUrl"
            :src="outputUrl"
            :alt="`Result preview of ${source.name}`"
            class="max-h-[60vh] max-w-full object-contain"
          />
          <slot v-else name="preview" :url="sourceUrl" :bitmap="bitmap" />
        </div>
        <figcaption class="text-xs text-muted" aria-live="polite">
          <template v-if="output">Result, {{ output.width }} × {{ output.height }} px</template>
          <template v-else>Original, {{ bitmap.width }} × {{ bitmap.height }} px</template>
        </figcaption>
      </figure>

      <form class="flex flex-col gap-5 rounded-xl border border-line bg-panel p-5" @submit.prevent="apply">
        <div>
          <p class="truncate text-sm font-medium text-ink" :title="source.name">{{ source.name }}</p>
          <p class="mt-0.5 text-xs text-muted">
            {{ bitmap.width }} × {{ bitmap.height }} px, {{ formatBytes(source.bytes.byteLength) }}
          </p>
        </div>

        <slot name="controls" :bitmap="bitmap" />

        <label v-if="!lockedFormat" class="flex flex-col gap-1 text-xs font-medium text-muted">
          Format
          <select v-model="format" class="field">
            <option v-for="option in formats" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>

        <RangeField v-if="format !== 'image/png'" label="Quality" :min="10" :max="100" :value="quality" @change="(quality = $event)" />

        <ErrorNote v-if="job.error.value" :message="job.error.value" />

        <div v-if="job.status.value === 'running'" class="flex items-center gap-3">
          <ProgressBar :value="job.progress.value" :label="actionLabel" />
          <BaseButton variant="ghost" @click="job.cancel">Cancel</BaseButton>
        </div>

        <div v-if="output" class="rounded-md bg-surface px-3 py-2 text-xs text-muted">
          <p>
            {{ formatBytes(source.bytes.byteLength) }} →
            <span class="font-medium text-ink">{{ formatBytes(output.bytes.byteLength) }}</span>
          </p>
          <p v-if="savedTo" class="mt-1 break-all" role="status">Saved as {{ savedTo }}</p>
        </div>

        <div class="mt-auto flex flex-wrap gap-2">
          <BaseButton v-if="!output" variant="primary" :disabled="job.status.value === 'running'" @click="apply">
            {{ actionLabel }}
          </BaseButton>
          <template v-else>
            <BaseButton variant="primary" @click="save">
              <Download class="size-4" aria-hidden="true" />
              Save image
            </BaseButton>
            <BaseButton @click="output = null">
              <Pencil class="size-4" aria-hidden="true" />
              Edit again
            </BaseButton>
          </template>
          <BaseButton variant="ghost" @click="reset">
            <RotateCcw class="size-4" aria-hidden="true" />
            Start over
          </BaseButton>
        </div>
      </form>
    </div>
  </ToolShell>
</template>
