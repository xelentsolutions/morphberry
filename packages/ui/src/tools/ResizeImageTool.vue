<script setup lang="ts">
import RangeField from '../components/RangeField.vue'
import { exportFileName, formatBytes, type ToolDefinition } from '@morphberry/core'
import { decodeImage, fitSize, resizeImage, type OutputFormat } from '@morphberry/image-engine'
import { getPlatform, type PickedFile } from '@morphberry/platform'
import { Download, Link, RotateCcw, Unlink } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import ProgressBar from '../components/ProgressBar.vue'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'

const props = defineProps<{ tool: ToolDefinition }>()

const formats: { value: OutputFormat; label: string; extension: string }[] = [
  { value: 'image/jpeg', label: 'JPEG', extension: 'jpg' },
  { value: 'image/png', label: 'PNG', extension: 'png' },
  { value: 'image/webp', label: 'WebP', extension: 'webp' },
]

const source = shallowRef<PickedFile | null>(null)
const bitmap = shallowRef<ImageBitmap | null>(null)
const previewUrl = ref<string | null>(null)
const width = ref(0)
const height = ref(0)
const lockRatio = ref(true)
const format = ref<OutputFormat>('image/jpeg')
const quality = ref(85)
const loadError = ref<string | null>(null)
const output = shallowRef<{ name: string; type: string; bytes: Uint8Array } | null>(null)
const savedTo = ref<string | null>(null)
const outputUrl = ref<string | null>(null)

// Keep the preview in step with the latest result; fall back to the original when settings change.
watch(output, (result) => {
  if (outputUrl.value) {
    URL.revokeObjectURL(outputUrl.value)
  }

  outputUrl.value = result ? URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: result.type })) : null
}, { flush: 'sync' })

const job = useJob<Uint8Array>()

const validSize = computed(
  () => Number.isInteger(width.value) && Number.isInteger(height.value) && width.value > 0 && height.value > 0,
)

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
  previewUrl.value = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }))
  width.value = bitmap.value.width
  height.value = bitmap.value.height
  format.value = formats.some((option) => option.value === file.type) ? (file.type as OutputFormat) : 'image/png'
}

function onWidth(): void {
  if (lockRatio.value && bitmap.value && width.value > 0) {
    height.value = fitSize(bitmap.value, { width: width.value }).height
  }

  output.value = null
}

function onHeight(): void {
  if (lockRatio.value && bitmap.value && height.value > 0) {
    width.value = fitSize(bitmap.value, { height: height.value }).width
  }

  output.value = null
}

async function resize(): Promise<void> {
  const image = bitmap.value
  const file = source.value

  if (!image || !file || !validSize.value) {
    return
  }

  savedTo.value = null
  const bytes = await job.run((context) =>
    resizeImage(image, { width: width.value, height: height.value, format: format.value, quality: quality.value / 100 }, context),
  )

  if (bytes) {
    const extension = formats.find((option) => option.value === format.value)!.extension
    output.value = { name: exportFileName(file.name, `${width.value}x${height.value}`, extension), type: format.value, bytes }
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
  bitmap.value?.close()
  bitmap.value = null
  source.value = null
  output.value = null
  loadError.value = null
  savedTo.value = null

  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = null
  }
}

onBeforeUnmount(reset)
</script>

<template>
  <ToolShell :tool="props.tool">
    <template v-if="!source">
      <DropZone :accept="props.tool.accepts" hint="JPEG, PNG, WebP, GIF, BMP or AVIF" @files="load" @rejected="loadError = $event" />
      <ErrorNote v-if="loadError" :message="loadError" />
    </template>

    <div v-else class="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <figure class="flex flex-col gap-2">
        <div class="checkerboard flex min-h-72 items-center justify-center overflow-hidden rounded-xl border border-line p-4">
          <img
            :src="outputUrl ?? previewUrl ?? ''"
            :alt="output ? `Resized preview of ${source.name}` : `Preview of ${source.name}`"
            class="max-h-[60vh] max-w-full object-contain"
          />
        </div>
        <figcaption class="text-xs text-muted" aria-live="polite">
          <template v-if="output">Resized result, {{ width }} × {{ height }} px</template>
          <template v-else>Original, {{ bitmap?.width }} × {{ bitmap?.height }} px</template>
        </figcaption>
      </figure>

      <form class="flex flex-col gap-5 rounded-xl border border-line bg-panel p-5" @submit.prevent="resize">
        <div>
          <p class="truncate text-sm font-medium text-ink" :title="source.name">{{ source.name }}</p>
          <p class="mt-0.5 text-xs text-muted">
            {{ bitmap?.width }} × {{ bitmap?.height }} px, {{ formatBytes(source.bytes.byteLength) }}
          </p>
        </div>

        <fieldset class="flex items-end gap-2">
          <legend class="sr-only">Dimensions</legend>
          <label class="flex flex-1 flex-col gap-1 text-xs font-medium text-muted">
            Width (px)
            <input v-model.number="width" type="number" min="1" step="1" class="field" @input="onWidth" />
          </label>
          <button
            type="button"
            class="mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            :aria-pressed="lockRatio"
            :aria-label="lockRatio ? 'Aspect ratio locked' : 'Aspect ratio unlocked'"
            @click="lockRatio = !lockRatio"
          >
            <component :is="lockRatio ? Link : Unlink" class="size-4" aria-hidden="true" />
          </button>
          <label class="flex flex-1 flex-col gap-1 text-xs font-medium text-muted">
            Height (px)
            <input v-model.number="height" type="number" min="1" step="1" class="field" @input="onHeight" />
          </label>
        </fieldset>

        <label class="flex flex-col gap-1 text-xs font-medium text-muted">
          Format
          <select v-model="format" class="field" @change="output = null">
            <option v-for="option in formats" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>

        <RangeField v-if="format !== 'image/png'" label="Quality" :min="10" :max="100" :value="quality" @change="(quality = $event), output = null" />

        <ErrorNote v-if="job.error.value" :message="job.error.value" />

        <div v-if="job.status.value === 'running'" class="flex items-center gap-3">
          <ProgressBar :value="job.progress.value" label="Resizing image" />
          <BaseButton variant="ghost" @click="job.cancel">Cancel</BaseButton>
        </div>

        <div v-if="output" class="rounded-md bg-surface px-3 py-2 text-xs text-muted">
          <p>
            {{ formatBytes(source.bytes.byteLength) }} → <span class="font-medium text-ink">{{ formatBytes(output.bytes.byteLength) }}</span>
          </p>
          <p v-if="savedTo" class="mt-1 break-all" role="status">Saved as {{ savedTo }}</p>
        </div>

        <div class="mt-auto flex flex-wrap gap-2">
          <BaseButton v-if="!output" variant="primary" :disabled="!validSize || job.status.value === 'running'" @click="resize">
            Resize
          </BaseButton>
          <BaseButton v-else variant="primary" @click="save">
            <Download class="size-4" aria-hidden="true" />
            Save image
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
