<script setup lang="ts">
import { assertFileSize, defaultLimits, exportFileName, formatBytes, type ToolDefinition } from '@morphberry/core'
import { cleanMetadata, kindOf, labels, type CleanResult, type FileKind } from '@morphberry/metadata-engine'
import { getPlatform, type OutputFile, type PickedFile } from '@morphberry/platform'
import { Check, Download, File as FileIcon, FileText, Film, Image as ImageIcon, MapPin, Plus, RotateCcw, X } from 'lucide-vue-next'
import { computed, reactive, ref, shallowRef, watch, type Component } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import DropZone from '../components/DropZone.vue'
import ErrorNote from '../components/ErrorNote.vue'
import ToolShell from '../components/ToolShell.vue'

const props = defineProps<{ tool: ToolDefinition }>()

interface Entry {
  id: number
  file: PickedFile
  kind: FileKind | null
  status: 'waiting' | 'done' | 'failed'
  result: CleanResult | null
  error: string | null
}

/** Videos are cleaned without being copied piece by piece, so much larger ones are fine. */
const videoLimit = { ...defaultLimits, maxFileBytes: 1024 * 1024 * 1024 }

const icons: Record<FileKind, Component> = { photo: ImageIcon, video: Film, pdf: FileText, office: FileText }

const options = reactive({ keepOrientation: true, keepColorProfile: true, keepResolution: true })

let nextId = 1
const entries = shallowRef<Entry[]>([])
const rejected = ref<string | null>(null)
const savedTo = ref<string | null>(null)

const finished = computed(() => entries.value.filter((entry) => entry.result !== null))
const working = computed(() => entries.value.some((entry) => entry.status === 'waiting'))
const summary = computed(() => {
  const total = entries.value.length
  const found = finished.value.filter((entry) => entry.result!.removed.length > 0).length

  return `${total} ${total === 1 ? 'file' : 'files'}${working.value ? '' : `, ${found} with hidden details`}`
})

function update(id: number, changes: Partial<Entry>): void {
  entries.value = entries.value.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry))
}

// Files are cleaned one after another, so a large video never competes with the rest.
let queue = Promise.resolve()

function clean(ids: number[]): void {
  for (const id of ids) {
    update(id, { status: 'waiting', result: null, error: null })
  }

  queue = queue.then(async () => {
    for (const id of ids) {
      const entry = entries.value.find((candidate) => candidate.id === id)

      if (!entry) {
        continue
      }

      // Give the page a moment to show "Cleaning" before the work starts.
      await new Promise((resolve) => setTimeout(resolve))

      try {
        assertFileSize(entry.file.bytes.byteLength, entry.kind === 'video' ? videoLimit : defaultLimits)
        update(id, { status: 'done', result: await cleanMetadata(entry.file.bytes, { ...options }) })
      } catch (error) {
        update(id, { status: 'failed', error: error instanceof Error ? error.message : 'This file could not be cleaned.' })
      }
    }
  })
}

function add(files: PickedFile[]): void {
  rejected.value = null
  savedTo.value = null
  const added = files.map((file): Entry => ({ id: nextId++, file, kind: kindOf(file.bytes), status: 'waiting', result: null, error: null }))
  entries.value = [...entries.value, ...added]
  clean(added.map((entry) => entry.id))
}

async function browse(): Promise<void> {
  add(await (await getPlatform()).openFiles({ accept: props.tool.accepts, multiple: true }))
}

// The three choices only change photos and the pictures inside Office files.
watch(options, () => {
  savedTo.value = null
  clean(entries.value.filter((entry) => entry.kind === 'photo' || entry.kind === 'office').map((entry) => entry.id))
})

function output(entry: Entry): OutputFile {
  return { name: exportFileName(entry.file.name, 'clean'), type: entry.file.type, bytes: entry.result!.bytes }
}

async function save(entry: Entry): Promise<void> {
  const file = output(entry)
  const result = await (await getPlatform()).saveFile(file)
  savedTo.value = result.saved ? (result.location ?? file.name) : null
}

async function saveAll(): Promise<void> {
  const files = finished.value.map(output)
  const result = await (await getPlatform()).saveFiles(files)
  savedTo.value = result.saved ? (result.location ?? `${files.length} cleaned ${files.length === 1 ? 'copy' : 'copies'}`) : null
}

function remove(id: number): void {
  entries.value = entries.value.filter((entry) => entry.id !== id)
}

function reset(): void {
  entries.value = []
  rejected.value = null
  savedTo.value = null
}
</script>

<template>
  <ToolShell :tool="props.tool">
    <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div class="flex min-w-0 flex-col gap-4">
        <template v-if="entries.length === 0">
          <DropZone
            :accept="props.tool.accepts"
            multiple
            hint="Photos (JPEG, PNG, WebP, GIF, HEIC, AVIF), videos (MP4, MOV), PDFs and Word, Excel or PowerPoint files, old and new."
            @files="add"
            @rejected="rejected = $event"
          />
          <ErrorNote v-if="rejected" :message="rejected" />
        </template>

        <template v-else>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-sm text-muted" role="status">{{ summary }}</p>
            <div class="flex flex-wrap gap-2">
              <BaseButton @click="browse">
                <Plus class="size-4" aria-hidden="true" />
                Add files
              </BaseButton>
              <BaseButton variant="primary" :disabled="working || finished.length === 0" @click="saveAll">
                <Download class="size-4" aria-hidden="true" />
                {{ finished.length === 1 ? 'Save cleaned copy' : `Save ${finished.length} cleaned copies` }}
              </BaseButton>
              <BaseButton variant="ghost" @click="reset">
                <RotateCcw class="size-4" aria-hidden="true" />
                Start over
              </BaseButton>
            </div>
          </div>

          <p v-if="savedTo" role="status" class="break-all text-sm text-muted">Saved {{ savedTo }}</p>

          <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            <li v-for="entry in entries" :key="entry.id" class="flex items-start gap-3 px-4 py-3">
              <component :is="entry.kind ? icons[entry.kind] : FileIcon" class="mt-0.5 size-[18px] shrink-0 text-muted" aria-hidden="true" />

              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-baseline gap-x-2">
                  <span class="min-w-0 truncate text-sm font-medium text-ink" :title="entry.file.name">{{ entry.file.name }}</span>
                  <span class="text-xs tabular-nums text-muted">
                    {{ formatBytes(entry.file.bytes.byteLength) }}
                    <template v-if="entry.result && entry.result.bytes.byteLength !== entry.file.bytes.byteLength">
                      to {{ formatBytes(entry.result.bytes.byteLength) }}
                    </template>
                  </span>
                </p>

                <p v-if="entry.status === 'waiting'" class="mt-1 text-xs text-muted">Cleaning</p>
                <p v-else-if="entry.error" class="mt-1 text-xs text-danger">{{ entry.error }}</p>
                <p v-else-if="entry.result && entry.result.removed.length === 0" class="mt-1 flex items-center gap-1.5 text-xs text-muted">
                  <Check class="size-3.5 text-ok" aria-hidden="true" />
                  Nothing hidden was found
                </p>
                <div v-else-if="entry.result" class="mt-1.5">
                  <p class="sr-only">Removed:</p>
                  <ul class="flex flex-wrap gap-1.5">
                    <li
                      v-for="item in entry.result.removed"
                      :key="item"
                      class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs"
                      :class="item === labels.location ? 'border-privacy/40 bg-privacy/10 text-privacy' : 'border-line text-muted'"
                    >
                      <MapPin v-if="item === labels.location" class="size-3" aria-hidden="true" />
                      <span class="line-through decoration-current/40">{{ item }}</span>
                    </li>
                  </ul>
                </div>
              </div>

              <button
                v-if="entry.result"
                type="button"
                class="icon-button"
                :aria-label="`Save cleaned copy of ${entry.file.name}`"
                title="Save cleaned copy"
                @click="save(entry)"
              >
                <Download class="size-4" aria-hidden="true" />
              </button>
              <button type="button" class="icon-button" :aria-label="`Remove ${entry.file.name} from the list`" title="Remove from the list" @click="remove(entry.id)">
                <X class="size-4" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </template>
      </div>

      <aside class="flex flex-col gap-4 rounded-xl border border-line bg-panel p-4" aria-labelledby="keep-heading">
        <div>
          <h2 id="keep-heading" class="text-sm font-semibold text-ink">What to keep</h2>
          <p class="mt-0.5 text-xs leading-relaxed text-muted">These affect how a photo looks or prints, and say nothing about you.</p>
        </div>

        <label class="flex items-start justify-between gap-4">
          <span>
            <span class="block text-sm text-ink">Orientation</span>
            <span class="block text-xs leading-relaxed text-muted">Photos stay the right way up.</span>
          </span>
          <input v-model="options.keepOrientation" type="checkbox" role="switch" class="mt-0.5 shrink-0" />
        </label>

        <label class="flex items-start justify-between gap-4">
          <span>
            <span class="block text-sm text-ink">Colour profile</span>
            <span class="block text-xs leading-relaxed text-muted">Colours look the same as before.</span>
          </span>
          <input v-model="options.keepColorProfile" type="checkbox" role="switch" class="mt-0.5 shrink-0" />
        </label>

        <label class="flex items-start justify-between gap-4">
          <span>
            <span class="block text-sm text-ink">Print resolution</span>
            <span class="block text-xs leading-relaxed text-muted">Prints come out the same size.</span>
          </span>
          <input v-model="options.keepResolution" type="checkbox" role="switch" class="mt-0.5 shrink-0" />
        </label>

        <div class="flex flex-col gap-2 border-t border-line pt-3 text-xs leading-relaxed text-muted">
          <p>Your original files are never changed. Cleaned copies are saved with “-clean” added to the name.</p>
          <p>Nothing is re-encoded, so photos and videos keep their full quality.</p>
          <p>Only hidden details are removed. Anything you can see, such as faces, text or a watermark, stays.</p>
        </div>
      </aside>
    </div>
  </ToolShell>
</template>
