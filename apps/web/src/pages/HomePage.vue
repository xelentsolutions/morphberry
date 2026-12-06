<script setup lang="ts">
import { formatBytes } from '@morphberry/core'
import { fileToPicked, getPlatform, type PickedFile } from '@morphberry/platform'
import { handOffFiles, tools } from '@morphberry/ui'
import { ArrowRight, Upload, X } from 'lucide-vue-next'
import { computed, ref, shallowRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { categories } from '../categories'
import { toolIcons } from '../toolIcons'

const router = useRouter()

const everyType = [...new Set(tools.all().flatMap((tool) => tool.accepts))]
const chosen = shallowRef<PickedFile[]>([])
const dragging = ref(false)
const problem = ref<string | null>(null)

/** Tools that can open every file that was chosen, with their category for colouring. */
const suggestions = computed(() =>
  tools
    .all()
    .filter((tool) => chosen.value.every((file) => tool.accepts.includes(file.type)))
    .map((tool) => ({ tool, group: categories.find((group) => group.category === tool.category)! })),
)

const chosenSummary = computed(() => {
  const [first, ...rest] = chosen.value

  if (!first) {
    return ''
  }

  return rest.length === 0 ? first.name : `${first.name} and ${rest.length} more`
})

function choose(files: PickedFile[]): void {
  problem.value = null
  const usable = files.filter((file) => everyType.includes(file.type))

  if (usable.length === 0) {
    if (files.length > 0) {
      problem.value = 'That kind of file cannot be opened here. Try an image (JPEG, PNG, WebP, GIF, BMP, AVIF) or a PDF.'
    }

    return
  }

  chosen.value = usable
}

async function browse(): Promise<void> {
  choose(await (await getPlatform()).openFiles({ accept: everyType, multiple: true }))
}

async function onDrop(event: DragEvent): Promise<void> {
  dragging.value = false
  choose(await Promise.all([...(event.dataTransfer?.files ?? [])].map(fileToPicked)))
}

function open(toolId: string): void {
  handOffFiles(chosen.value)
  void router.push({ name: 'tool', params: { toolId } })
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-6xl px-5 py-8 md:px-10 md:py-12">
      <h1 class="max-w-3xl font-display text-[2.5rem] font-semibold leading-[1.03] tracking-[-0.025em] text-ink md:text-[3.5rem]">
        Edit images and PDFs without uploading them.
      </h1>
      <p class="mt-4 max-w-xl text-base leading-relaxed text-muted">
        Everything here runs in this window, on your own computer. Your files stay where they are.
      </p>

      <!-- Start from a file: drop one, then pick what to do with it. -->
      <div class="mt-9 grid overflow-hidden rounded-xl border border-line bg-panel lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div
          class="flex min-h-72 flex-col p-6 md:p-8"
          :class="dragging ? 'bg-accent/10' : ''"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <template v-if="chosen.length === 0">
            <button
              type="button"
              class="flex flex-1 flex-col items-start justify-center gap-3 rounded-lg border border-dashed px-6 py-8 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              :class="dragging ? 'border-accent' : 'border-muted/50 hover:border-accent hover:bg-raised'"
              @click="browse"
            >
              <Upload class="size-6 text-accent" aria-hidden="true" />
              <span class="font-display text-2xl font-semibold tracking-tight text-ink">Drop an image or PDF here</span>
              <span class="text-sm text-muted">or click to choose a file. You pick what to do with it next.</span>
            </button>
            <p v-if="problem" role="alert" class="mt-3 text-sm text-danger">{{ problem }}</p>
          </template>

          <template v-else>
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="truncate font-display text-xl font-semibold tracking-tight text-ink" :title="chosenSummary">{{ chosenSummary }}</p>
                <p class="mt-0.5 text-sm text-muted">
                  {{ formatBytes(chosen.reduce((total, file) => total + file.bytes.byteLength, 0)) }}. What do you want to do with it?
                </p>
              </div>
              <button type="button" class="icon-button" aria-label="Choose a different file" title="Choose a different file" @click="chosen = []">
                <X class="size-4" aria-hidden="true" />
              </button>
            </div>

            <ul v-if="suggestions.length > 0" class="mt-4 grid gap-1 sm:grid-cols-2">
              <li v-for="{ tool, group } in suggestions" :key="tool.id">
                <button
                  type="button"
                  class="flex w-full items-center gap-2.5 rounded-md border border-line px-3 py-2 text-left text-sm text-ink hover:border-accent hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
                  @click="open(tool.id)"
                >
                  <component :is="toolIcons[tool.id]" class="size-4 shrink-0" :class="group.text" aria-hidden="true" />
                  {{ tool.title }}
                </button>
              </li>
            </ul>
            <p v-else class="mt-4 text-sm text-muted">
              No single tool opens all of these together. Choose files of one kind, or images and PDFs to combine into one PDF.
            </p>
          </template>
        </div>

        <!-- The editor, drawn small. Purely a picture: the link below it is the way in. -->
        <RouterLink
          :to="{ name: 'tool', params: { toolId: 'image-editor' } }"
          class="group relative flex min-h-72 flex-col justify-end overflow-hidden border-t border-line bg-surface p-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:p-8 lg:border-l lg:border-t-0"
        >
          <div class="pointer-events-none absolute inset-x-6 top-6 bottom-24 flex gap-1.5 md:inset-x-8 md:top-8" aria-hidden="true">
            <div class="flex w-5 flex-col gap-1 rounded-md border border-line bg-panel p-1">
              <span v-for="index in 7" :key="index" class="aspect-square rounded-[2px]" :class="index === 3 ? 'bg-accent' : 'bg-line'" />
            </div>
            <div class="checkerboard relative flex-1 overflow-hidden rounded-md border border-line">
              <span class="absolute left-[24%] top-[12%] aspect-square w-[30%] rounded-full bg-image mix-blend-screen" />
              <span class="absolute left-[46%] top-[12%] aspect-square w-[30%] rounded-full bg-pdf mix-blend-screen" />
              <span class="absolute left-[35%] top-[40%] aspect-square w-[30%] rounded-full bg-ai mix-blend-screen" />
              <span class="absolute left-[12%] top-[8%] h-[84%] w-[76%] border border-dashed border-ink/70" />
            </div>
            <div class="flex w-14 flex-col gap-1.5 rounded-md border border-line bg-panel p-1.5">
              <span class="h-1 w-8 rounded-full bg-muted/60" />
              <span class="h-0.5 rounded-full bg-accent" />
              <span class="h-0.5 w-3/4 rounded-full bg-accent" />
              <span class="mt-1 h-1 w-6 rounded-full bg-muted/60" />
              <span class="h-2.5 rounded-[2px] bg-raised" />
              <span class="h-2.5 rounded-[2px] bg-raised" />
            </div>
          </div>

          <span class="relative font-display text-xl font-semibold tracking-tight text-ink">Image editor</span>
          <span class="relative mt-0.5 flex items-center gap-1.5 text-sm text-muted group-hover:text-ink">
            Layers, selections, retouching and filters, with tabs for several images
            <ArrowRight class="size-4 shrink-0 text-accent" aria-hidden="true" />
          </span>
        </RouterLink>
      </div>

      <div class="mt-12 grid gap-x-10 gap-y-12 md:grid-cols-2 xl:grid-cols-4">
        <section v-for="group in categories" :key="group.category" :aria-labelledby="`tools-${group.category}`">
          <!-- The rule under each heading is in that category's colour, so the columns can be told apart at a glance. -->
          <div class="relative border-b border-line pb-3">
            <h2 :id="`tools-${group.category}`" class="font-display text-xl font-semibold tracking-tight text-ink">{{ group.label }}</h2>
            <p class="mt-0.5 text-sm text-muted">{{ group.summary }}</p>
            <span class="absolute -bottom-px left-0 h-0.5 w-10" :class="group.swatch" aria-hidden="true" />
          </div>

          <ul>
            <li v-for="tool in tools.byCategory(group.category)" :key="tool.id" class="border-b border-line/60">
              <RouterLink
                :to="{ name: 'tool', params: { toolId: tool.id } }"
                class="-mx-2 flex items-start gap-3 rounded-md px-2 py-3 hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
              >
                <component :is="toolIcons[tool.id]" class="mt-0.5 size-[18px] shrink-0" :class="group.text" aria-hidden="true" />
                <span class="min-w-0">
                  <span class="block text-[15px] font-medium text-ink">{{ tool.title }}</span>
                  <span class="mt-0.5 block text-[13px] leading-snug text-muted">{{ tool.description }}</span>
                </span>
              </RouterLink>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>
