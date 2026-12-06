<script setup lang="ts">
import RangeField from '../components/RangeField.vue'
import type { ToolDefinition } from '@morphberry/core'
import { boxBlur, centeredRect, editPixels, type Rect } from '@morphberry/image-engine'
import { computed, ref, shallowRef } from 'vue'
import ImageWorkspace from '../components/ImageWorkspace.vue'
import LivePreview from '../components/LivePreview.vue'
import RegionSelector from '../components/RegionSelector.vue'

defineProps<{ tool: ToolDefinition }>()

const bitmap = shallowRef<ImageBitmap | null>(null)
const mode = ref<'whole' | 'area'>('whole')
const strength = ref(40)
const rect = ref<Rect>({ x: 0, y: 0, width: 1, height: 1 })

const settingsKey = computed(() => JSON.stringify([mode.value, strength.value, rect.value]))

/** Blur radius in full-size pixels, relative to the image so it looks the same at any resolution. */
function radius(image: { width: number; height: number }): number {
  return Math.max(1, (strength.value / 100) * 0.05 * Math.max(image.width, image.height))
}

function onLoaded(image: ImageBitmap): void {
  bitmap.value = image
  rect.value = centeredRect(image, null, 0.4)
}

function preview(image: ImageData, scale: number): void {
  const source = bitmap.value

  if (!source) {
    return
  }

  const region =
    mode.value === 'area'
      ? {
          x: rect.value.x * scale,
          y: rect.value.y * scale,
          width: rect.value.width * scale,
          height: rect.value.height * scale,
        }
      : undefined

  boxBlur(image.data, image.width, image.height, radius(source) * scale, region)
}

function render(): HTMLCanvasElement {
  const source = bitmap.value!

  return editPixels(source, (image) =>
    boxBlur(image.data, image.width, image.height, radius(source), mode.value === 'area' ? rect.value : undefined),
  )
}
</script>

<template>
  <ImageWorkspace
    :tool="tool"
    suffix="blurred"
    action-label="Apply blur"
    :render="render"
    :settings-key="settingsKey"
    @loaded="onLoaded"
    @cleared="bitmap = null"
  >
    <template #preview="{ bitmap: image }">
      <RegionSelector v-model="rect" :width="image.width" :height="image.height" :active="mode === 'area'">
        <LivePreview :bitmap="image" :process="preview" :watch-key="settingsKey" />
      </RegionSelector>
    </template>

    <template #controls>
      <fieldset class="flex flex-col gap-2 text-sm text-ink">
        <legend class="mb-1 text-xs font-medium text-muted">What to blur</legend>
        <label class="flex items-center gap-2">
          <input v-model="mode" type="radio" value="whole" class="accent-accent" />
          Whole image
        </label>
        <label class="flex items-center gap-2">
          <input v-model="mode" type="radio" value="area" class="accent-accent" />
          Selected area
        </label>
      </fieldset>

      <RangeField label="Strength" :min="1" :max="100" :value="strength" @change="(strength = $event)" />
      <p v-if="mode === 'area'" class="text-xs text-muted">Drag the box over the part you want to hide.</p>
    </template>
  </ImageWorkspace>
</template>
