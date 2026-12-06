<script setup lang="ts">
import { fileToPicked, getPlatform, mimeFromName, type PickedFile } from '@morphberry/platform'
import { Upload } from 'lucide-vue-next'
import { onMounted, ref } from 'vue'
import { takeHandedOffFiles } from '../handoff'

const props = withDefaults(defineProps<{ accept: string[]; multiple?: boolean; hint: string }>(), {
  multiple: false,
})

const emit = defineEmits<{ files: [files: PickedFile[]]; rejected: [message: string] }>()

const dragging = ref(false)

// A file chosen on the home page arrives here, so the tool opens with it already loaded.
onMounted(() => {
  const files = takeHandedOffFiles(props.accept, props.multiple)

  if (files.length > 0) {
    emit('files', files)
  }
})

async function browse(): Promise<void> {
  const platform = await getPlatform()
  const files = await platform.openFiles({ accept: props.accept, multiple: props.multiple })

  if (files.length > 0) {
    emit('files', files)
  }
}

async function onDrop(event: DragEvent): Promise<void> {
  dragging.value = false
  const dropped = [...(event.dataTransfer?.files ?? [])]
  // Some kinds of file, such as .psd, arrive with no type; the file name settles it.
  const accepted = dropped.filter((file) => props.accept.includes(file.type || mimeFromName(file.name)))

  if (accepted.length === 0) {
    if (dropped.length > 0) {
      emit('rejected', 'That file type is not supported by this tool.')
    }

    return
  }

  const chosen = props.multiple ? accepted : accepted.slice(0, 1)
  emit('files', await Promise.all(chosen.map(fileToPicked)))
}
</script>

<template>
  <button
    type="button"
    class="flex w-full flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-6 py-20 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :class="dragging ? 'border-accent bg-accent/10' : 'border-muted/50 bg-panel hover:border-accent hover:bg-raised'"
    @click="browse"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <Upload class="size-6 text-accent" aria-hidden="true" />
    <span class="font-display text-lg font-semibold tracking-tight text-ink">Drop a file here or click to browse</span>
    <span class="text-xs text-muted">{{ hint }}</span>
  </button>
</template>
