import { ref } from 'vue'

const storageKey = 'morphberry-swatches'
const defaults = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#007aff', '#5856d6', '#af52de', '#ff2d55']
const limit = 32

function load(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')

    if (Array.isArray(saved) && saved.every((item) => typeof item === 'string' && /^#[0-9a-f]{6}$/.test(item))) {
      return saved as string[]
    }
  } catch {
    // Unreadable saved swatches fall back to the defaults.
  }

  return [...defaults]
}

/** Saved colours, shared by every colour picker and kept on this device. */
export const swatches = ref<string[]>(load())

function save(): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(swatches.value))
  } catch {
    // Storage can be unavailable; the swatches then last for this session only.
  }
}

export function addSwatch(hex: string): void {
  if (!swatches.value.includes(hex)) {
    swatches.value = [...swatches.value, hex].slice(-limit)
    save()
  }
}

export function removeSwatch(hex: string): void {
  swatches.value = swatches.value.filter((swatch) => swatch !== hex)
  save()
}
