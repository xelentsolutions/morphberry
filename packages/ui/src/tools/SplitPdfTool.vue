<script setup lang="ts">
import { formatBytes, pageFileName, type ToolDefinition } from '@morphberry/core'
import { openPdfPreview, splitPdf, type PdfPreview } from '@morphberry/pdf-engine'
import { getPlatform, type OutputFile, type PickedFile } from '@morphberry/platform'
import { Download, RotateCcw } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import PdfPageThumb from '../components/PdfPageThumb.vue'
import ProgressBar from '../components/ProgressBar.vue'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'

const props = defineProps<{ tool: ToolDefinition }>()

const maxThumbnails = 48

const source = shallowRef<PickedFile | null>(null)
const preview = shallowRef<PdfPreview | null>(null)
const loadError = ref<string | null>(null)
const savedTo = ref<string | null>(null)
const outputs = shallowRef<OutputFile[]>([])

const job = useJob<Uint8Array[]>()

const thumbnailPages = computed(() =>
  Array.from({ length: Math.min(preview.value?.pageCount ?? 0, maxThumbnails) }, (_, index) => index + 1),
)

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

async function split(): Promise<void> {
  const file = source.value

  if (!file) {
    return
  }

  savedTo.value = null
  const parts = await job.run((context) => splitPdf(file.bytes, context))

  if (parts) {
    outputs.value = parts.map((bytes, index) => ({
      name: pageFileName(file.name, index + 1, parts.length, 'pdf'),
      type: 'application/pdf',
      bytes,
    }))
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
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-4">
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-ink" :title="source.name">{{ source.name }}</p>
          <p class="mt-0.5 text-xs text-muted">
            {{ preview.pageCount }} {{ preview.pageCount === 1 ? 'page' : 'pages' }}, {{ formatBytes(source.bytes.byteLength) }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <BaseButton v-if="outputs.length === 0" variant="primary" :disabled="job.status.value === 'running'" @click="split">
            Split into {{ preview.pageCount }} {{ preview.pageCount === 1 ? 'file' : 'files' }}
          </BaseButton>
          <BaseButton v-else variant="primary" @click="save">
            <Download class="size-4" aria-hidden="true" />
            Save {{ outputs.length }} {{ outputs.length === 1 ? 'file' : 'files' }}
          </BaseButton>
          <BaseButton variant="ghost" @click="reset">
            <RotateCcw class="size-4" aria-hidden="true" />
            Start over
          </BaseButton>
        </div>
      </div>

      <div v-if="job.status.value === 'running'" class="flex items-center gap-3">
        <ProgressBar :value="job.progress.value" label="Splitting PDF" />
        <BaseButton variant="ghost" @click="job.cancel">Cancel</BaseButton>
      </div>

      <ErrorNote v-if="job.error.value" :message="job.error.value" />
      <p v-if="savedTo" role="status" class="break-all text-sm text-muted">Saved to {{ savedTo }}</p>

      <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4 rounded-xl border border-line bg-surface p-4">
        <PdfPageThumb v-for="page in thumbnailPages" :key="page" :preview="preview" :page="page" />
      </div>
      <p v-if="preview.pageCount > maxThumbnails" class="text-xs text-muted">
        Showing the first {{ maxThumbnails }} pages. All {{ preview.pageCount }} pages will be split.
      </p>
    </template>
  </ToolShell>
</template>
