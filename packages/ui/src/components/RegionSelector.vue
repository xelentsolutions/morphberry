<script setup lang="ts">
import type { Rect } from '@morphberry/image-engine'
import { computed, onBeforeUnmount, ref } from 'vue'

/**
 * Sizes its content to fit the page and, when active, overlays a movable, resizable
 * rectangle. The rectangle is expressed in image pixels, not screen pixels.
 */
const props = withDefaults(
  defineProps<{ width: number; height: number; active?: boolean; aspect?: number | null; dim?: boolean }>(),
  { active: true, aspect: null, dim: false },
)

const rect = defineModel<Rect>({ required: true })

type Direction = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

const handleClasses: Record<Exclude<Direction, 'move'>, string> = {
  nw: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
  ne: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
  sw: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
  se: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
  n: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize',
  s: 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize',
  w: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
  e: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
}

const minSize = 8
const wrapper = ref<HTMLElement | null>(null)

// A fixed aspect ratio can only be kept from the corners.
const handles = computed(() =>
  (Object.keys(handleClasses) as Exclude<Direction, 'move'>[]).filter(
    (direction) => !props.aspect || direction.length === 2,
  ),
)

const frameStyle = computed(() => ({
  aspectRatio: `${props.width} / ${props.height}`,
  width: `min(100%, calc(60vh * ${props.width / props.height}))`,
}))

const boxStyle = computed(() => ({
  left: `${(rect.value.x / props.width) * 100}%`,
  top: `${(rect.value.y / props.height) * 100}%`,
  width: `${(rect.value.width / props.width) * 100}%`,
  height: `${(rect.value.height / props.height) * 100}%`,
}))

let drag: { direction: Direction; startX: number; startY: number; scale: number; origin: Rect } | null = null

function start(event: PointerEvent, direction: Direction): void {
  if (!wrapper.value || event.button !== 0) {
    return
  }

  event.preventDefault()
  drag = {
    direction,
    startX: event.clientX,
    startY: event.clientY,
    scale: props.width / wrapper.value.getBoundingClientRect().width,
    origin: { ...rect.value },
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function onMove(event: PointerEvent): void {
  if (!drag) {
    return
  }

  const dx = (event.clientX - drag.startX) * drag.scale
  const dy = (event.clientY - drag.startY) * drag.scale
  rect.value = drag.direction === 'move' ? moved(drag.origin, dx, dy) : resized(drag.origin, drag.direction, dx, dy)
}

function stop(): void {
  drag = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', stop)
  window.removeEventListener('pointercancel', stop)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function moved(origin: Rect, dx: number, dy: number): Rect {
  return {
    ...origin,
    x: Math.round(clamp(origin.x + dx, 0, props.width - origin.width)),
    y: Math.round(clamp(origin.y + dy, 0, props.height - origin.height)),
  }
}

function resized(origin: Rect, direction: Direction, dx: number, dy: number): Rect {
  let left = origin.x
  let top = origin.y
  let right = origin.x + origin.width
  let bottom = origin.y + origin.height

  if (direction.includes('w')) {
    left = clamp(left + dx, 0, right - minSize)
  }

  if (direction.includes('e')) {
    right = clamp(right + dx, left + minSize, props.width)
  }

  if (props.aspect) {
    // Height follows width; shrink both if the result would leave the image.
    const north = direction.includes('n')
    const room = north ? bottom : props.height - top
    let width = right - left
    let height = width / props.aspect

    if (height > room) {
      height = room
      width = height * props.aspect
    }

    if (direction.includes('w')) {
      left = right - width
    } else {
      right = left + width
    }

    if (north) {
      top = bottom - height
    } else {
      bottom = top + height
    }
  } else {
    if (direction.includes('n')) {
      top = clamp(top + dy, 0, bottom - minSize)
    }

    if (direction.includes('s')) {
      bottom = clamp(bottom + dy, top + minSize, props.height)
    }
  }

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.max(1, Math.round(right - left)),
    height: Math.max(1, Math.round(bottom - top)),
  }
}

function onKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? 10 : 1
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const move = moves[event.key]

  if (move) {
    event.preventDefault()
    rect.value = moved(rect.value, move[0], move[1])
  }
}

onBeforeUnmount(stop)
</script>

<template>
  <div ref="wrapper" class="relative mx-auto touch-none overflow-hidden select-none" :style="frameStyle">
    <slot />
    <div
      v-if="active"
      class="absolute cursor-move border border-white outline-1 outline-black/60 focus-visible:outline-2 focus-visible:outline-accent"
      :class="{ 'shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]': dim }"
      :style="boxStyle"
      tabindex="0"
      role="group"
      aria-label="Selected area. Use the arrow keys to move it."
      @pointerdown="start($event, 'move')"
      @keydown="onKey"
    >
      <span
        v-for="direction in handles"
        :key="direction"
        class="absolute size-3 rounded-full border border-black/60 bg-white"
        :class="handleClasses[direction]"
        @pointerdown.stop="start($event, direction)"
      />
    </div>
  </div>
</template>
