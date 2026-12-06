<script setup lang="ts">
import { exportFileName, formatBytes, type ToolDefinition } from '@morphberry/core'
import { bitmapToCanvas, decodeImage, encodeCanvas, flattenOnWhite } from '@morphberry/image-engine'
import { combineToPdf, type CombineItem } from '@morphberry/pdf-engine'
import { getPlatform, type OutputFile, type PickedFile } from '@morphberry/platform'
import { ArrowDown, ArrowUp, Download, Plus, RotateCcw, X } from 'lucide-vue-next'
import { ref, shallowRef } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import ProgressBar from '../components/ProgressBar.vue'
import ToolShell from '../components/ToolShell.vue'
import { useJob } from '../composables/useJob'

const props = defineProps<{ tool: ToolDefinition }>()

interface Entry {
  id: number
  file: PickedFile
}

let nextId = 1
const entries = shallowRef<Entry[]>([])
const output = shallowRef<OutputFile | null>(null)
const savedTo = ref<string | null>(null)
const rejected = ref<string | null>(null)

const job = useJob<Uint8Array>()

function add(files: PickedFile[]): void {
  rejected.value = null
  output.value = null
  entries.value = [...entries.value, ...files.map((file) => ({ id: nextId++, file }))]
}

async function browse(): Promise<void> {
  add(await (await getPlatform()).openFiles({ accept: props.tool.accepts, multiple: true }))
}

function move(index: number, offset: number): void {
  const list = [...entries.value]
  const entry = list[index]
  const other = list[index + offset]

  if (entry && other) {
    list[index] = other
    list[index + offset] = entry
    entries.value = list
    output.value = null
  }
}

function remove(index: number): void {
  entries.value = entries.value.filter((_, position) => position !== index)
  output.value = null
}

/** PDFs pass through untouched; images are re-encoded so EXIF rotation and every format are handled. */
async function toItem(file: PickedFile): Promise<CombineItem> {
  if (file.type === 'application/pdf') {
    return { kind: 'pdf', bytes: file.bytes }
  }

  const bitmap = await decodeImage(file.bytes, file.type)

  try {
    const canvas = bitmapToCanvas(bitmap)

    return file.type === 'image/jpeg'
      ? { kind: 'image', type: 'image/jpeg', bytes: await encodeCanvas(flattenOnWhite(canvas), 'image/jpeg', 0.92) }
      : { kind: 'image', type: 'image/png', bytes: await encodeCanvas(canvas, 'image/png', 1) }
  } finally {
    bitmap.close()
  }
}

async function combine(): Promise<void> {
  const files = entries.value.map((entry) => entry.file)
  const first = files[0]

  if (!first) {
    return
  }

  savedTo.value = null
  const bytes = await job.run(async (context) => {
    const items: CombineItem[] = []

    for (const [index, file] of files.entries()) {
      try {
        items.push(await toItem(file))
      } catch (error) {
        throw new Error(`${file.name}: ${error instanceof Error ? error.message : 'could not be read.'}`)
      }

      context.progress(((index + 1) / files.length) * 0.5)
    }

    return combineToPdf(items, {
      signal: context.signal,
      progress: (fraction) => context.progress(0.5 + fraction * 0.5),
    })
  })

  if (bytes) {
    output.value = { name: exportFileName(first.name, 'combined', 'pdf'), type: 'application/pdf', bytes }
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
  entries.value = []
  output.value = null
  savedTo.value = null
  rejected.value = null
}
</script>

<template>
  <ToolShell :tool="props.tool">
    <template v-if="entries.length === 0">
      <DropZone :accept="props.tool.accepts" multiple hint="PDFs and images, in any mix" @files="add" @rejected="rejected = $event" />
      <ErrorNote v-if="rejected" :message="rejected" />
    </template>

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">
          {{ entries.length }} {{ entries.length === 1 ? 'file' : 'files' }}. They are combined from top to bottom.
        </p>
        <div class="flex flex-wrap gap-2">
          <BaseButton @click="browse">
            <Plus class="size-4" aria-hidden="true" />
            Add files
          </BaseButton>
          <BaseButton v-if="!output" variant="primary" :disabled="job.status.value === 'running'" @click="combine">
            Combine into one PDF
          </BaseButton>
          <BaseButton v-else variant="primary" @click="save">
            <Download class="size-4" aria-hidden="true" />
            Save PDF ({{ formatBytes(output.bytes.byteLength) }})
          </BaseButton>
          <BaseButton variant="ghost" @click="reset">
            <RotateCcw class="size-4" aria-hidden="true" />
            Start over
          </BaseButton>
        </div>
      </div>

      <div v-if="job.status.value === 'running'" class="flex items-center gap-3">
        <ProgressBar :value="job.progress.value" label="Combining files" />
        <BaseButton variant="ghost" @click="job.cancel">Cancel</BaseButton>
      </div>

      <ErrorNote v-if="job.error.value" :message="job.error.value" />
      <p v-if="savedTo" role="status" class="break-all text-sm text-muted">Saved as {{ savedTo }}</p>

      <ol class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        <li v-for="(entry, index) in entries" :key="entry.id" class="flex items-center gap-3 px-4 py-2.5">
          <span class="w-6 text-right text-xs tabular-nums text-muted">{{ index + 1 }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm text-ink" :title="entry.file.name">{{ entry.file.name }}</span>
            <span class="text-xs text-muted">
              {{ entry.file.type === 'application/pdf' ? 'PDF' : 'Image' }}, {{ formatBytes(entry.file.bytes.byteLength) }}
            </span>
          </span>
          <button type="button" class="icon-button" :disabled="index === 0" :aria-label="`Move ${entry.file.name} up`" @click="move(index, -1)">
            <ArrowUp class="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="icon-button"
            :disabled="index === entries.length - 1"
            :aria-label="`Move ${entry.file.name} down`"
            @click="move(index, 1)"
          >
            <ArrowDown class="size-4" aria-hidden="true" />
          </button>
          <button type="button" class="icon-button" :aria-label="`Remove ${entry.file.name}`" @click="remove(index)">
            <X class="size-4" aria-hidden="true" />
          </button>
        </li>
      </ol>
    </template>
  </ToolShell>
</template>
