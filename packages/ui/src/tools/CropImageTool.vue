<script setup lang="ts">
import type { ToolDefinition } from '@morphberry/core'
import { centeredRect, drawOriented, orientedSize, type Orientation, type Rect } from '@morphberry/image-engine'
import { FlipHorizontal, FlipVertical, RotateCcw, RotateCw } from 'lucide-vue-next'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import BaseButton from '../components/BaseButton.vue'
import ImageWorkspace from '../components/ImageWorkspace.vue'
import RangeField from '../components/RangeField.vue'
import RegionSelector from '../components/RegionSelector.vue'
import AspectRatioPicker from '../crop/AspectRatioPicker.vue'
import { ratioFor } from '../crop/cropPresets'

defineProps<{ tool: ToolDefinition }>()

const previewLimit = 1400

const bitmap = shallowRef<ImageBitmap | null>(null)
const previewCanvas = ref<HTMLCanvasElement | null>(null)
const rect = ref<Rect>({ x: 0, y: 0, width: 1, height: 1 })
const ratioKey = ref('free')
const orientation = reactive<Orientation>({ turns: 0, flipX: false, flipY: false, straighten: 0 })

/** Size of the picture as it is shown: quarter turns swap width and height. */
const size = computed(() =>
  bitmap.value ? orientedSize(bitmap.value.width, bitmap.value.height, orientation.turns) : { width: 1, height: 1 },
)
const originalAspect = computed(() => size.value.width / size.value.height)
const aspect = computed(() => ratioFor(ratioKey.value, originalAspect.value))
const settingsKey = computed(() => JSON.stringify([rect.value, orientation]))

function resetRect(): void {
  rect.value = centeredRect(size.value, aspect.value, aspect.value ? 0.9 : 0.8)
}

function onLoaded(image: ImageBitmap): void {
  bitmap.value = image
  ratioKey.value = 'free'
  Object.assign(orientation, { turns: 0, flipX: false, flipY: false, straighten: 0 })
  resetRect()
}

/** Draws the turned, mirrored and straightened picture at a size suited to the screen. */
function drawPreview(): void {
  const canvas = previewCanvas.value
  const image = bitmap.value

  if (!canvas || !image) {
    return
  }

  const scale = Math.min(1, previewLimit / Math.max(size.value.width, size.value.height))
  canvas.width = Math.max(1, Math.round(size.value.width * scale))
  canvas.height = Math.max(1, Math.round(size.value.height * scale))
  drawOriented(canvas.getContext('2d')!, image, image.width, image.height, orientation, scale)
}

watch([previewCanvas, bitmap, orientation], drawPreview, { flush: 'post' })

// A new ratio, or a quarter turn that changes the picture's shape, starts the crop box afresh.
watch([ratioKey, () => orientation.turns], () => {
  if (bitmap.value) {
    resetRect()
  }
})

function turn(quarters: 1 | -1): void {
  orientation.turns = (orientation.turns + quarters + 4) % 4
}

function setWidth(event: Event): void {
  const value = (event.target as HTMLInputElement).valueAsNumber

  if (!bitmap.value || !(value > 0)) {
    return
  }

  let width = Math.min(Math.round(value), size.value.width - rect.value.x)
  let height = aspect.value ? Math.round(width / aspect.value) : rect.value.height

  if (rect.value.y + height > size.value.height) {
    height = size.value.height - rect.value.y
    width = aspect.value ? Math.round(height * aspect.value) : width
  }

  rect.value = { ...rect.value, width: Math.max(1, width), height: Math.max(1, height) }
}

function setHeight(event: Event): void {
  const value = (event.target as HTMLInputElement).valueAsNumber

  if (!bitmap.value || !(value > 0)) {
    return
  }

  let height = Math.min(Math.round(value), size.value.height - rect.value.y)
  let width = aspect.value ? Math.round(height * aspect.value) : rect.value.width

  if (rect.value.x + width > size.value.width) {
    width = size.value.width - rect.value.x
    height = aspect.value ? Math.round(width / aspect.value) : height
  }

  rect.value = { ...rect.value, width: Math.max(1, width), height: Math.max(1, height) }
}

/** The cropped area at full resolution, drawn straight from the original picture. */
function render(): HTMLCanvasElement {
  const image = bitmap.value!
  const canvas = document.createElement('canvas')
  canvas.width = rect.value.width
  canvas.height = rect.value.height
  const context = canvas.getContext('2d')!
  context.translate(-rect.value.x, -rect.value.y)
  drawOriented(context, image, image.width, image.height, orientation)

  return canvas
}
</script>

<template>
  <ImageWorkspace
    :tool="tool"
    suffix="cropped"
    action-label="Crop"
    :render="render"
    :settings-key="settingsKey"
    @loaded="onLoaded"
    @cleared="bitmap = null"
  >
    <template #preview>
      <RegionSelector v-model="rect" :width="size.width" :height="size.height" :aspect="aspect" dim>
        <canvas ref="previewCanvas" class="block size-full" aria-label="Image being cropped" />
      </RegionSelector>
    </template>

    <template #controls>
      <div class="flex flex-col gap-1.5">
        <RangeField
          label="Straighten"
          unit="°"
          :min="-45"
          :max="45"
          :step="0.5"
          :value="orientation.straighten"
          @change="orientation.straighten = $event"
        />
        <button
          v-if="orientation.straighten !== 0"
          type="button"
          class="self-end text-xs text-accent underline underline-offset-2"
          @click="orientation.straighten = 0"
        >
          Reset to level
        </button>
      </div>

      <div>
        <p class="mb-1.5 text-xs font-medium text-muted">Rotate and flip</p>
        <div class="grid grid-cols-4 gap-1">
          <BaseButton aria-label="Rotate left" title="Rotate left" @click="turn(-1)">
            <RotateCcw class="size-4" aria-hidden="true" />
          </BaseButton>
          <BaseButton aria-label="Rotate right" title="Rotate right" @click="turn(1)">
            <RotateCw class="size-4" aria-hidden="true" />
          </BaseButton>
          <BaseButton
            aria-label="Flip horizontally"
            title="Flip horizontally"
            :aria-pressed="orientation.flipX"
            @click="orientation.flipX = !orientation.flipX"
          >
            <FlipHorizontal class="size-4" aria-hidden="true" />
          </BaseButton>
          <BaseButton
            aria-label="Flip vertically"
            title="Flip vertically"
            :aria-pressed="orientation.flipY"
            @click="orientation.flipY = !orientation.flipY"
          >
            <FlipVertical class="size-4" aria-hidden="true" />
          </BaseButton>
        </div>
      </div>

      <div>
        <p class="mb-1.5 text-xs font-medium text-muted">Aspect ratio</p>
        <AspectRatioPicker v-model="ratioKey" :original-aspect="originalAspect" />
      </div>

      <fieldset class="flex gap-2">
        <legend class="sr-only">Crop size</legend>
        <label class="flex flex-1 flex-col gap-1 text-xs font-medium text-muted">
          Width (px)
          <input type="number" min="1" step="1" class="field" :value="rect.width" @change="setWidth" />
        </label>
        <label class="flex flex-1 flex-col gap-1 text-xs font-medium text-muted">
          Height (px)
          <input type="number" min="1" step="1" class="field" :value="rect.height" @change="setHeight" />
        </label>
      </fieldset>
      <p class="text-xs text-muted">Drag the box to move it, or drag its handles to resize.</p>
    </template>
  </ImageWorkspace>
</template>
