<script setup lang="ts">
import type { PdfPreview } from '@morphberry/pdf-engine'
import { onMounted, ref } from 'vue'

const props = defineProps<{ preview: PdfPreview; page: number }>()

const canvas = ref<HTMLCanvasElement | null>(null)

onMounted(async () => {
  if (canvas.value) {
    await props.preview.renderPage(props.page, canvas.value, 140)
  }
})
</script>

<template>
  <figure class="flex flex-col items-center gap-1.5">
    <canvas ref="canvas" class="rounded border border-line bg-white shadow-sm" :aria-label="`Page ${page}`" />
    <figcaption class="text-xs tabular-nums text-muted">{{ page }}</figcaption>
  </figure>
</template>
