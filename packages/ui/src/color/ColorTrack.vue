<script setup lang="ts">
import { computed, ref } from 'vue'

/** A slider whose track is painted with any CSS background, used for hue, opacity and RGB. */
const props = defineProps<{ value: number; max: number; background: string; label: string }>()

const emit = defineEmits<{ change: [value: number] }>()

const thumb = 20
const track = ref<HTMLElement | null>(null)

const left = computed(() => `calc(${thumb / 2}px + (100% - ${thumb}px) * ${props.value / props.max})`)

function fromPointer(event: PointerEvent): void {
  const box = track.value!.getBoundingClientRect()
  const fraction = Math.min(1, Math.max(0, (event.clientX - box.left - thumb / 2) / (box.width - thumb)))
  emit('change', Math.round(fraction * props.max))
}

function onPointerDown(event: PointerEvent): void {
  track.value!.setPointerCapture(event.pointerId)
  fromPointer(event)
}

function onPointerMove(event: PointerEvent): void {
  if (track.value!.hasPointerCapture(event.pointerId)) {
    fromPointer(event)
  }
}

function onKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? Math.max(1, Math.round(props.max / 10)) : 1
  const moves: Record<string, number> = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }
  const move = moves[event.key]

  if (move !== undefined) {
    event.preventDefault()
    emit('change', Math.min(props.max, Math.max(0, props.value + move)))
  }
}
</script>

<template>
  <div
    ref="track"
    role="slider"
    tabindex="0"
    :aria-label="label"
    aria-valuemin="0"
    :aria-valuemax="max"
    :aria-valuenow="value"
    class="relative h-6 min-w-0 flex-1 cursor-pointer touch-none rounded-md ring-1 ring-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :style="{ background }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @keydown="onKey"
  >
    <span
      class="pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md ring-1 ring-black/25"
      :style="{ left }"
    />
  </div>
</template>
