<script setup lang="ts">
import { bitmapToCanvas } from '@morphberry/image-engine'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * Shows a reduced-size copy of the image and re-applies `process` whenever `watchKey`
 * changes. `scale` tells the processor how much smaller the preview is than the original.
 */
const props = defineProps<{
  bitmap: ImageBitmap
  process: (image: ImageData, scale: number) => void
  watchKey: string
}>()

const maxSide = 1000
const canvas = ref<HTMLCanvasElement | null>(null)
let base: ImageData | null = null
let scale = 1
let frame = 0

function prepare(): void {
  scale = Math.min(1, maxSide / Math.max(props.bitmap.width, props.bitmap.height))
  const source = bitmapToCanvas(props.bitmap, undefined, scale)
  base = source.getContext('2d')!.getImageData(0, 0, source.width, source.height)

  if (canvas.value) {
    canvas.value.width = source.width
    canvas.value.height = source.height
  }

  draw()
}

function draw(): void {
  if (!base || !canvas.value) {
    return
  }

  const image = new ImageData(new Uint8ClampedArray(base.data), base.width, base.height)
  props.process(image, scale)
  canvas.value.getContext('2d')!.putImageData(image, 0, 0)
}

function schedule(): void {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(draw)
}

onMounted(prepare)
watch(() => props.bitmap, prepare)
watch(() => props.watchKey, schedule)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <canvas ref="canvas" class="block size-full" aria-label="Live preview" />
</template>
