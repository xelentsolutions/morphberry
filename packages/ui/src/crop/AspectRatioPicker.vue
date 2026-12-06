<script setup lang="ts">
import { cropPresets, type CropPreset } from './cropPresets'

/** A grid of aspect ratios. Each button shows a small box in the shape it stands for. */
defineProps<{ modelValue: string; originalAspect: number }>()

const emit = defineEmits<{ 'update:modelValue': [key: string] }>()

const box = 18

function shape(preset: CropPreset, originalAspect: number): { width: string; height: string } | null {
  const ratio = preset.ratio === 'original' ? originalAspect : preset.ratio

  if (!ratio) {
    return null
  }

  // The longer side is always `box` pixels; very long shapes keep a visible short side.
  const width = ratio >= 1 ? box : Math.max(5, box * ratio)
  const height = ratio >= 1 ? Math.max(5, box / ratio) : box

  return { width: `${width}px`, height: `${height}px` }
}
</script>

<template>
  <div role="radiogroup" aria-label="Aspect ratio" class="grid grid-cols-4 gap-1">
    <button
      v-for="preset in cropPresets"
      :key="preset.key"
      type="button"
      role="radio"
      :aria-checked="modelValue === preset.key"
      class="flex min-h-14 flex-col items-center justify-start gap-1 rounded-md border px-0.5 py-1.5 text-center text-[10px] leading-tight focus-visible:outline-2 focus-visible:outline-accent"
      :class="
        modelValue === preset.key
          ? 'border-accent bg-accent/10 font-medium text-accent'
          : 'border-transparent text-muted hover:bg-raised hover:text-ink'
      "
      @click="emit('update:modelValue', preset.key)"
    >
      <span class="flex size-5 items-center justify-center" aria-hidden="true">
        <span
          v-if="shape(preset, originalAspect)"
          class="rounded-[2px] border-[1.5px] border-current"
          :style="shape(preset, originalAspect) ?? undefined"
        />
        <!-- Freeform: a dashed box, since it has no fixed shape. -->
        <span v-else class="size-4 rounded-[2px] border-[1.5px] border-dashed border-current" />
      </span>
      {{ preset.label }}
    </button>
  </div>
</template>
