<script setup lang="ts">
import {
  blendPixels,
  getRestoreModel,
  ImageRestorer,
  restoreDownloadBytes,
  restoreModels,
  type Backend,
  type BackendPreference,
} from '@morphberry/ai-engine'
import { formatBytes, type JobContext, type ToolDefinition } from '@morphberry/core'
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import ImageWorkspace from '../components/ImageWorkspace.vue'
import RangeField from '../components/RangeField.vue'
import RegionSelector from '../components/RegionSelector.vue'

/** AI Denoise and AI Sharpen share this screen; the tool id decides which model runs. */
const props = defineProps<{ tool: ToolDefinition }>()

const sharpen = props.tool.id === 'ai-sharpen'
const query = new URLSearchParams(globalThis.location?.search ?? '')
// Diagnostic switch: ?model=<id> runs a different model from the list, for comparing candidates.
const override = restoreModels.find((candidate) => candidate.id === query.get('model'))
const model = override ?? getRestoreModel(sharpen ? 'sharpen' : 'denoise')
const restorer = new ImageRestorer()

const bitmap = shallowRef<ImageBitmap | null>(null)
const strength = ref(100)
const stage = ref<string | null>(null)
const summary = ref<string | null>(null)
const unused = { x: 0, y: 0, width: 1, height: 1 }

// The model's result is kept, so changing the strength afterwards only needs a quick re-mix.
let original: ImageData | null = null
let processed: ImageData | null = null

// Diagnostic switch: add ?backend=wasm or ?backend=webgpu to the address to force one.
const requested = query.get('backend')
const backend: BackendPreference = requested === 'wasm' || requested === 'webgpu' ? requested : 'auto'

const megapixels = computed(() => (bitmap.value ? (bitmap.value.width * bitmap.value.height) / 1_000_000 : 0))

function onLoaded(image: ImageBitmap): void {
  bitmap.value = image
  original = null
  processed = null
  summary.value = null
}

function onCleared(): void {
  bitmap.value = null
  original = null
  processed = null
  summary.value = null
}

function describe(where: Backend, seconds: number): string {
  return `Processed on your ${where === 'webgpu' ? 'graphics card' : 'processor'} in ${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} seconds.`
}

async function render(context: JobContext): Promise<HTMLCanvasElement> {
  const image = bitmap.value!
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const target = canvas.getContext('2d')!

  if (!processed || !original) {
    summary.value = null
    stage.value = 'Preparing the model…'

    try {
      const loaded = await restorer.load(model.id, {
        backend,
        signal: context.signal,
        onProgress: (fraction) => {
          stage.value =
            fraction < 1 ? `Downloading the model (first time only): ${Math.round(fraction * 100)}%` : 'Starting the model…'
          context.progress(fraction * 0.2)
        },
      })

      target.drawImage(image, 0, 0)
      original = target.getImageData(0, 0, canvas.width, canvas.height)
      const started = performance.now()
      processed = await restorer.restore(image, {
        signal: context.signal,
        onProgress: (fraction) => {
          stage.value = `${sharpen ? 'Sharpening' : 'Removing noise'}: ${Math.round(fraction * 100)}%`
          context.progress(0.2 + fraction * 0.8)
        },
      })
      summary.value = describe(loaded.backend, (performance.now() - started) / 1000)
    } finally {
      stage.value = null
    }
  }

  const mixed = blendPixels(original.data, processed.data, strength.value / 100)
  target.putImageData(new ImageData(mixed, canvas.width, canvas.height), 0, 0)

  return canvas
}

onBeforeUnmount(() => restorer.dispose())
</script>

<template>
  <ImageWorkspace
    :tool="tool"
    :suffix="sharpen ? 'sharpened' : 'denoised'"
    :action-label="sharpen ? 'Sharpen' : 'Denoise'"
    :render="render"
    :settings-key="String(strength)"
    @loaded="onLoaded"
    @cleared="onCleared"
  >
    <template #preview="{ url, bitmap: image }">
      <RegionSelector :model-value="unused" :width="image.width" :height="image.height" :active="false">
        <img :src="url" :alt="sharpen ? 'Image before sharpening' : 'Image before noise removal'" class="block size-full" />
      </RegionSelector>
    </template>

    <template #controls>
      <RangeField label="Strength" :min="10" :max="100" :value="strength" @change="strength = $event" />
      <p class="text-xs leading-relaxed text-muted">
        <template v-if="sharpen">Recovers detail lost to slight blur or camera shake.</template>
        <template v-else>Reduces grain and speckle, such as in photos taken in low light.</template>
        The model ({{ formatBytes(restoreDownloadBytes(model)) }}) is downloaded once and kept on this device.
      </p>
      <p v-if="megapixels > 4" class="text-xs leading-relaxed text-muted">
        This is a {{ megapixels.toFixed(1) }}-megapixel image. The whole image is processed at full size, so this can take a
        while, especially without a graphics card. You can cancel at any time.
      </p>
      <p v-if="stage" class="text-xs font-medium text-ink" role="status">{{ stage }}</p>
      <p v-else-if="summary" class="text-xs text-muted" role="status">{{ summary }}</p>
    </template>
  </ImageWorkspace>
</template>
