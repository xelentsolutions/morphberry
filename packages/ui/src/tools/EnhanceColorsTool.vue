<script setup lang="ts">
import RangeField from '../components/RangeField.vue'
import type { ToolDefinition } from '@morphberry/core'
import { adjustPixels, editPixels, type Adjustments } from '@morphberry/image-engine'
import { computed, reactive, shallowRef } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import ImageWorkspace from '../components/ImageWorkspace.vue'
import LivePreview from '../components/LivePreview.vue'
import RegionSelector from '../components/RegionSelector.vue'

defineProps<{ tool: ToolDefinition }>()

const sliders: { key: keyof Adjustments; label: string }[] = [
  { key: 'brightness', label: 'Brightness' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'saturation', label: 'Saturation' },
]

const bitmap = shallowRef<ImageBitmap | null>(null)
const adjustments = reactive<Adjustments>({ brightness: 0, contrast: 0, saturation: 0 })
const unused = { x: 0, y: 0, width: 1, height: 1 }

const settingsKey = computed(() => JSON.stringify(adjustments))
const unchanged = computed(() => sliders.every((slider) => adjustments[slider.key] === 0))

function resetSliders(): void {
  sliders.forEach((slider) => (adjustments[slider.key] = 0))
}

function onLoaded(image: ImageBitmap): void {
  bitmap.value = image
  resetSliders()
}

function preview(image: ImageData): void {
  adjustPixels(image.data, adjustments)
}

function render(): HTMLCanvasElement {
  return editPixels(bitmap.value!, (image) => adjustPixels(image.data, adjustments))
}
</script>

<template>
  <ImageWorkspace
    :tool="tool"
    suffix="enhanced"
    action-label="Apply changes"
    :render="render"
    :settings-key="settingsKey"
    @loaded="onLoaded"
    @cleared="bitmap = null"
  >
    <template #preview="{ bitmap: image }">
      <RegionSelector :model-value="unused" :width="image.width" :height="image.height" :active="false">
        <LivePreview :bitmap="image" :process="preview" :watch-key="settingsKey" />
      </RegionSelector>
    </template>

    <template #controls>
      <RangeField
        v-for="slider in sliders"
        :key="slider.key"
        :label="slider.label"
        :min="-100"
        :max="100"
        :value="adjustments[slider.key]"
        @change="adjustments[slider.key] = $event"
      />
      <BaseButton variant="ghost" class="self-start" :disabled="unchanged" @click="resetSliders">Reset sliders</BaseButton>
    </template>
  </ImageWorkspace>
</template>
