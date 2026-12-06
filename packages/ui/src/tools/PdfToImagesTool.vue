<script setup lang="ts">
import { formatBytes, pageFileName, throwIfCancelled, type ToolDefinition } from '@morphberry/core'
import { encodeCanvas } from '@morphberry/image-engine'
import { openPdfPreview, type PdfPreview } from '@morphberry/pdf-engine'
import { getPlatform, type OutputFile, type PickedFile } from '@morphberry/platform'
import { Download, RotateCcw } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import PdfPageThumb from '../components/PdfPageThumb.vue'
import ProgressBar from '../components/ProgressBar.vue'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'

const props = defineProps<{ tool: ToolDefinition }>()

const maxThumbnails = 48
const resolutions = [
  { dpi: 72, label: 'Screen (72 DPI)' },
  { dpi: 150, label: 'Standard (150 DPI)' },
  { dpi: 300, label: 'Print (300 DPI)' },
]

const source = shallowRef<PickedFile | null>(null)
const preview = shallowRef<PdfPreview | null>(null)
const loadError = ref<string | null>(null)
const savedTo = ref<string | null>(null)
const outputs = shallowRef<OutputFile[]>([])
const format = ref<'image/jpeg' | 'image/png'>('image/jpeg')
const dpi = ref(150)

const job = useJob<OutputFile[]>()

const thumbnailPages = computed(() =>
  Array.from({ length: Math.min(preview.value?.pageCount ?? 0, maxThumbnails) }, (_, index) => index + 1),
)
const totalBytes = computed(() => outputs.value.reduce((sum, file) => sum + file.bytes.byteLength, 0))

watch([format, dpi], () => {
  outputs.value = []
  savedTo.value = null
})

async function load(files: PickedFile[]): Promise<void> {
  const file = files[0]

  if (!file) {
    return
  }

  await reset()

  try {
    preview.value = await openPdfPreview(file.bytes)
  } catch (error) {
    const encrypted = error instanceof Error && error.name === 'PasswordException'
    loadError.value = encrypted
      ? 'This PDF is password-protected. Remove the password and try again.'
      : 'This file is not a valid PDF or is damaged.'

    return
  }

  source.value = file
}

async function convert(): Promise<void> {
  const file = source.value
  const pdf = preview.value

  if (!file || !pdf) {
    return
  }

  savedTo.value = null
  const chosen = format.value
  const extension = chosen === 'image/jpeg' ? 'jpg' : 'png'
  const scale = dpi.value / 72

  const images = await job.run(async (context) => {
    const result: OutputFile[] = []

    for (let page = 1; page <= pdf.pageCount; page++) {
      throwIfCancelled(context.signal)
      const canvas = await pdf.renderPageAtScale(page, scale)
      result.push({
        name: pageFileName(file.name, page, pdf.pageCount, extension),
        type: chosen,
        bytes: await encodeCanvas(canvas, chosen, 0.9),
      })
      context.progress(page / pdf.pageCount)
    }

    return result
  })

  if (images) {
    outputs.value = images
  }
}

async function save(): Promise<void> {
  const result = await (await getPlatform()).saveFiles(outputs.value)
  savedTo.value = result.saved ? (result.location ?? 'your downloads folder') : null
}

async function reset(): Promise<void> {
  job.reset()
  await preview.value?.destroy()
  preview.value = null
  source.value = null
  outputs.value = []
  loadError.value = null
  savedTo.value = null
}

onBeforeUnmount(reset)
</script>

<template>
  <ToolShell :tool="props.tool">
    <template v-if="!source || !preview">
      <DropZone :accept="props.tool.accepts" hint="One PDF file" @files="load" @rejected="loadError = $event" />
      <ErrorNote v-if="loadError" :message="loadError" />
    </template>

    <template v-else>
      <div class="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-line bg-panel p-4">
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-ink" :title="source.name">{{ source.name }}</p>
          <p class="mt-0.5 text-xs text-muted">
            {{ preview.pageCount }} {{ preview.pageCount === 1 ? 'page' : 'pages' }}, {{ formatBytes(source.bytes.byteLength) }}
          </p>
        </div>

        <div class="flex flex-wrap items-end gap-3">
          <label class="flex flex-col gap-1 text-xs font-medium text-muted">
            Format
            <select v-model="format" class="field w-28">
              <option value="image/jpeg">JPEG</option>
              <option value="image/png">PNG</option>
            </select>
          </label>
          <label class="flex flex-col gap-1 text-xs font-medium text-muted">
            Resolution
            <select v-model.number="dpi" class="field w-44">
              <option v-for="option in resolutions" :key="option.dpi" :value="option.dpi">{{ option.label }}</option>
            </select>
          </label>
          <BaseButton v-if="outputs.length === 0" variant="primary" :disabled="job.status.value === 'running'" @click="convert">
            Convert {{ preview.pageCount }} {{ preview.pageCount === 1 ? 'page' : 'pages' }}
          </BaseButton>
          <BaseButton v-else variant="primary" @click="save">
            <Download class="size-4" aria-hidden="true" />
            Save {{ outputs.length }} {{ outputs.length === 1 ? 'image' : 'images' }} ({{ formatBytes(totalBytes) }})
          </BaseButton>
          <BaseButton variant="ghost" @click="reset">
            <RotateCcw class="size-4" aria-hidden="true" />
            Start over
          </BaseButton>
        </div>
      </div>

      <div v-if="job.status.value === 'running'" class="flex items-center gap-3">
        <ProgressBar :value="job.progress.value" label="Converting pages" />
        <BaseButton variant="ghost" @click="job.cancel">Cancel</BaseButton>
      </div>

      <ErrorNote v-if="job.error.value" :message="job.error.value" />
      <p v-if="savedTo" role="status" class="break-all text-sm text-muted">Saved to {{ savedTo }}</p>

      <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4 rounded-xl border border-line bg-surface p-4">
        <PdfPageThumb v-for="page in thumbnailPages" :key="page" :preview="preview" :page="page" />
      </div>
      <p v-if="preview.pageCount > maxThumbnails" class="text-xs text-muted">
        Showing the first {{ maxThumbnails }} pages. All {{ preview.pageCount }} pages will be converted.
      </p>
    </template>
  </ToolShell>
</template>
