<script setup lang="ts">
import { Check, Copy, LayoutGrid, Minus, Palette, Plus, SlidersHorizontal } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch, type Component } from 'vue'
import { colorGrid, formatHex, hexToRgb, hsvToRgb, parseHex, rgbToHex, rgbToHsv, type Rgb } from './colorMath'
import ColorTrack from './ColorTrack.vue'
import { addSwatch, removeSwatch, swatches } from './swatches'

/**
 * A colour button that opens a picker with three ways to choose a colour (a grid, a
 * spectrum and RGB sliders), plus a hex field and saved swatches. Pass `opacity` to
 * also offer an opacity slider; the hex field then shows eight digits.
 */
const props = withDefaults(defineProps<{ modelValue: string; opacity?: number; label: string }>(), {
  opacity: undefined,
})

const emit = defineEmits<{ 'update:modelValue': [hex: string]; 'update:opacity': [opacity: number] }>()

type Tab = 'grid' | 'spectrum' | 'sliders'

const tabs: { id: Tab; label: string; icon: Component }[] = [
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'spectrum', label: 'Spectrum', icon: Palette },
  { id: 'sliders', label: 'Sliders', icon: SlidersHorizontal },
]

const channels: { key: keyof Rgb; label: string; name: string }[] = [
  { key: 'r', label: 'R', name: 'Red' },
  { key: 'g', label: 'G', name: 'Green' },
  { key: 'b', label: 'B', name: 'Blue' },
]

const grid = colorGrid()
const checker = 'conic-gradient(#d4d4d4 25%, #ffffff 0 50%, #d4d4d4 0 75%, #ffffff 0) 0 0 / 12px 12px'
const hueTrack = 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)'

const open = ref(false)
const tab = ref<Tab>('grid')
const trigger = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const square = ref<HTMLElement | null>(null)
const position = ref({ left: 0, top: 0 })
const hexText = ref('')
const copied = ref(false)

// Hue and saturation are kept here because they cannot be recovered from greys or black.
const hsv = reactive({ h: 0, s: 0, v: 0 })

const color = computed(() => parseHex(props.modelValue)?.hex ?? '#000000')
const rgb = computed(() => hexToRgb(color.value))
const hasOpacity = computed(() => props.opacity !== undefined)
const display = computed(() => formatHex(color.value, props.opacity))
const saved = computed(() => swatches.value.includes(color.value))

const preview = computed(() => {
  const { r, g, b } = rgb.value
  const alpha = (props.opacity ?? 100) / 100

  return `linear-gradient(rgba(${r}, ${g}, ${b}, ${alpha}), rgba(${r}, ${g}, ${b}, ${alpha})), ${checker}`
})

const opacityTrack = computed(() => {
  const { r, g, b } = rgb.value

  return `linear-gradient(to right, rgba(${r}, ${g}, ${b}, 0), rgb(${r}, ${g}, ${b})), ${checker}`
})

const squareBackground = computed(
  () => `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
)

watch(
  color,
  (hex) => {
    if (rgbToHex(hsvToRgb(hsv)) !== hex) {
      Object.assign(hsv, rgbToHsv(hexToRgb(hex)))
    }
  },
  { immediate: true },
)

watch(display, (value) => (hexText.value = value), { immediate: true })

function setHex(hex: string): void {
  emit('update:modelValue', hex)
}

function setHsv(change: Partial<typeof hsv>): void {
  Object.assign(hsv, change)
  setHex(rgbToHex(hsvToRgb(hsv)))
}

function channelTrack(key: keyof Rgb): string {
  const low = rgbToHex({ ...rgb.value, [key]: 0 })
  const high = rgbToHex({ ...rgb.value, [key]: 255 })

  return `linear-gradient(to right, ${low}, ${high})`
}

function setChannel(key: keyof Rgb, value: number): void {
  if (Number.isFinite(value)) {
    setHex(rgbToHex({ ...rgb.value, [key]: value }))
  }
}

function squareFromPointer(event: PointerEvent): void {
  const box = square.value!.getBoundingClientRect()
  setHsv({
    s: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
    v: 1 - Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
  })
}

function onSquareDown(event: PointerEvent): void {
  square.value!.setPointerCapture(event.pointerId)
  squareFromPointer(event)
}

function onSquareMove(event: PointerEvent): void {
  if (square.value!.hasPointerCapture(event.pointerId)) {
    squareFromPointer(event)
  }
}

function onSquareKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? 0.1 : 0.02
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step],
  }
  const move = moves[event.key]

  if (move) {
    event.preventDefault()
    setHsv({ s: Math.min(1, Math.max(0, hsv.s + move[0])), v: Math.min(1, Math.max(0, hsv.v + move[1])) })
  }
}

function commitHex(): void {
  const parsed = parseHex(hexText.value)

  if (!parsed) {
    hexText.value = display.value

    return
  }

  setHex(parsed.hex)

  if (hasOpacity.value && parsed.opacity !== null) {
    emit('update:opacity', parsed.opacity)
  }

  hexText.value = display.value
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(display.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // Clipboard access can be refused; the value is still visible in the field to copy by hand.
  }
}

function place(): void {
  const button = trigger.value?.getBoundingClientRect()
  const box = panel.value?.getBoundingClientRect()

  if (!button || !box) {
    return
  }

  const margin = 8
  // Below the button and lined up with its right edge, moved as needed to stay on screen.
  const left = Math.min(window.innerWidth - box.width - margin, Math.max(margin, button.right - box.width))
  const below = button.bottom + 6
  const top = below + box.height > window.innerHeight - margin ? Math.max(margin, button.top - box.height - 6) : below
  position.value = { left, top }
}

function onOutside(event: PointerEvent): void {
  const target = event.target as Node

  if (!panel.value?.contains(target) && !trigger.value?.contains(target)) {
    close(false)
  }
}

function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation()
    close(true)
  }
}

async function show(): Promise<void> {
  open.value = true
  await nextTick()
  place()
  panel.value?.focus()
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
}

function close(refocus: boolean): void {
  open.value = false
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)

  if (refocus) {
    trigger.value?.focus()
  }
}

// The panel changes height between tabs, so it may need to move to stay on screen.
watch(tab, () => nextTick(place))

onBeforeUnmount(() => close(false))
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="h-8 w-12 shrink-0 rounded-md border border-line shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :style="{ background: preview }"
    :aria-label="`${label}: ${display}. Open colour picker`"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="open ? close(true) : show()"
  />

  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      role="dialog"
      tabindex="-1"
      :aria-label="`${label} colour picker`"
      class="fixed z-50 flex w-72 flex-col gap-3 rounded-xl border border-line bg-panel p-3 text-ink shadow-xl outline-none"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
      @keydown="onEscape"
    >
      <div role="tablist" aria-label="Ways to choose a colour" class="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          role="tab"
          :aria-selected="tab === item.id"
          :aria-label="item.label"
          :title="item.label"
          class="flex h-8 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-accent"
          :class="tab === item.id ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'"
          @click="tab = item.id"
        >
          <component :is="item.icon" class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div v-if="tab === 'grid'" role="group" aria-label="Colour grid" class="flex flex-col gap-0.5">
        <div v-for="(row, rowIndex) in grid" :key="rowIndex" class="grid grid-cols-12 gap-0.5">
          <button
            v-for="cell in row"
            :key="cell"
            type="button"
            class="aspect-square rounded-[3px] focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            :class="{ 'relative z-10 ring-2 ring-accent ring-offset-1 ring-offset-panel': cell === color }"
            :style="{ background: cell }"
            :aria-label="cell.toUpperCase()"
            :aria-pressed="cell === color"
            @click="setHex(cell)"
          />
        </div>
      </div>

      <template v-else-if="tab === 'spectrum'">
        <div
          ref="square"
          role="slider"
          tabindex="0"
          aria-label="Saturation and brightness. Use the arrow keys."
          :aria-valuetext="`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`"
          class="relative h-40 cursor-crosshair touch-none rounded-lg ring-1 ring-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          :style="{ background: squareBackground }"
          @pointerdown="onSquareDown"
          @pointermove="onSquareMove"
          @keydown="onSquareKey"
        >
          <span
            class="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
            :style="{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: color }"
          />
        </div>
        <div class="flex">
          <ColorTrack label="Hue" :value="Math.round(hsv.h)" :max="360" :background="hueTrack" @change="setHsv({ h: $event })" />
        </div>
      </template>

      <div v-else class="flex flex-col gap-2">
        <div v-for="channel in channels" :key="channel.key" class="flex items-center gap-2">
          <span class="w-3 text-xs font-semibold text-muted" aria-hidden="true">{{ channel.label }}</span>
          <ColorTrack
            :label="channel.name"
            :value="rgb[channel.key]"
            :max="255"
            :background="channelTrack(channel.key)"
            @change="setChannel(channel.key, $event)"
          />
          <input
            type="number"
            min="0"
            max="255"
            class="field !h-7 !w-14 !px-1.5 text-center text-xs tabular-nums"
            :aria-label="`${channel.name}, 0 to 255`"
            :value="rgb[channel.key]"
            @change="setChannel(channel.key, ($event.target as HTMLInputElement).valueAsNumber)"
          />
        </div>
      </div>

      <div v-if="hasOpacity" class="flex items-center gap-2 border-t border-line pt-3">
        <span class="text-xs font-medium text-muted">Opacity</span>
        <ColorTrack label="Opacity" :value="opacity ?? 100" :max="100" :background="opacityTrack" @change="emit('update:opacity', $event)" />
        <span class="w-9 text-right text-xs tabular-nums text-ink">{{ opacity }}%</span>
      </div>

      <div class="flex items-center gap-2 border-t border-line pt-3">
        <span class="size-8 shrink-0 rounded-md border border-line" :style="{ background: preview }" aria-hidden="true" />
        <input
          v-model="hexText"
          type="text"
          spellcheck="false"
          autocomplete="off"
          class="field !h-8 min-w-0 flex-1 font-mono text-xs uppercase"
          aria-label="Hex colour code"
          @change="commitHex"
          @keydown.enter.prevent="commitHex"
        />
        <button type="button" class="icon-button border border-line" :aria-label="copied ? 'Copied' : 'Copy colour code'" :title="copied ? 'Copied' : 'Copy'" @click="copy">
          <component :is="copied ? Check : Copy" class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div class="flex flex-col gap-2 border-t border-line pt-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-ink">Swatches</span>
          <button
            type="button"
            class="icon-button !size-7 border border-line"
            :aria-label="saved ? 'Remove this colour from swatches' : 'Save this colour as a swatch'"
            :title="saved ? 'Remove from swatches' : 'Save as swatch'"
            @click="saved ? removeSwatch(color) : addSwatch(color)"
          >
            <component :is="saved ? Minus : Plus" class="size-4" aria-hidden="true" />
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="swatch in swatches"
            :key="swatch"
            type="button"
            class="size-6 rounded-md border border-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            :class="{ 'ring-2 ring-accent ring-offset-1 ring-offset-panel': swatch === color }"
            :style="{ background: swatch }"
            :aria-label="`Use ${swatch.toUpperCase()}`"
            :aria-pressed="swatch === color"
            @click="setHex(swatch)"
          />
          <p v-if="swatches.length === 0" class="text-xs text-muted">No swatches saved. Use the plus button to add the current colour.</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>
