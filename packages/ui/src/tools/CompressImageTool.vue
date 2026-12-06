<script setup lang="ts">
import { compressImage } from '@morphberry/compression-engine'
import type { JobContext, ToolDefinition } from '@morphberry/core'
import { bitmapToCanvas, type OutputFormat } from '@morphberry/image-engine'
import { computed, ref, shallowRef } from 'vue'
import ImageWorkspace from '../components/ImageWorkspace.vue'
import RegionSelector from '../components/RegionSelector.vue'

defineProps<{ tool: ToolDefinition }>()

const colorChoices = [256, 128, 64, 32, 16]

const bitmap = shallowRef<ImageBitmap | null>(null)
const reduceColors = ref(true)
const colors = ref(256)
const unused = { x: 0, y: 0, width: 1, height: 1 }

const settingsKey = computed(() => `${reduceColors.value}:${colors.value}`)

function render(): HTMLCanvasElement {
  return bitmapToCanvas(bitmap.value!)
}

function encode(canvas: HTMLCanvasElement, format: OutputFormat, quality: number, context: JobContext): Promise<Uint8Array> {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)

  return compressImage(pixels, format, quality, context, {
    pngColors: reduceColors.value ? colors.value : undefined,
  })
}
</script>

<template>
  <ImageWorkspace
    :tool="tool"
    suffix="compressed"
    action-label="Compress"
    :render="render"
    :settings-key="settingsKey"
    :encoder="encode"
    :default-quality="75"
    @loaded="bitmap = $event"
    @cleared="bitmap = null"
  >
    <template #preview="{ url, bitmap: image }">
      <RegionSelector :model-value="unused" :width="image.width" :height="image.height" :active="false">
        <img :src="url" alt="Image being compressed" class="block size-full" />
      </RegionSelector>
    </template>

    <template #controls>
      <p class="text-xs leading-relaxed text-muted">JPEG and WebP get smaller as you lower the quality.</p>

      <fieldset class="flex flex-col gap-2 rounded-md border border-line p-3">
        <legend class="px-1 text-xs font-medium text-muted">PNG options</legend>
        <label class="flex items-start gap-2 text-sm text-ink">
          <input v-model="reduceColors" type="checkbox" class="mt-1 accent-accent" />
          <span>
            Reduce colours for a much smaller file
            <span class="block text-xs text-muted">Keeps transparency. Turn off to keep every pixel exactly.</span>
          </span>
        </label>
        <label v-if="reduceColors" class="flex flex-col gap-1 text-xs font-medium text-muted">
          Colours
          <select v-model.number="colors" class="field">
            <option v-for="choice in colorChoices" :key="choice" :value="choice">{{ choice }}</option>
          </select>
        </label>
      </fieldset>
    </template>
  </ImageWorkspace>
</template>
