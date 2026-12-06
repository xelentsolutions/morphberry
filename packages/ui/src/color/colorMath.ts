export interface Rgb {
  r: number
  g: number
  b: number
}

export interface Hsv {
  /** 0–360 */
  h: number
  /** 0–1 */
  s: number
  /** 0–1 */
  v: number
}

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)))
const pair = (value: number): string => clampByte(value).toString(16).padStart(2, '0')

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${pair(r)}${pair(g)}${pair(b)}`
}

export function hexToRgb(hex: string): Rgb {
  const parsed = parseHex(hex)
  const value = parsed ? parsed.hex.slice(1) : '000000'

  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  }
}

/**
 * Reads what a person may type: 3, 6 or 8 hex digits, with or without "#". Returns the
 * colour as "#rrggbb" and, for 8 digits, the opacity as 0–100. Null when it is not a colour.
 */
export function parseHex(text: string): { hex: string; opacity: number | null } | null {
  const value = text.trim().replace(/^#/, '').toLowerCase()

  if (!/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) {
    return null
  }

  const full = value.length === 3 ? [...value].map((digit) => digit + digit).join('') : value

  return {
    hex: `#${full.slice(0, 6)}`,
    opacity: full.length === 8 ? Math.round((parseInt(full.slice(6), 16) / 255) * 100) : null,
  }
}

/** "#RRGGBB", or "#RRGGBBAA" when an opacity (0–100) is given. */
export function formatHex(hex: string, opacity?: number): string {
  const alpha = opacity === undefined ? '' : pair((Math.min(100, Math.max(0, opacity)) / 100) * 255)

  return `${hex}${alpha}`.toUpperCase()
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const delta = max - Math.min(red, green, blue)
  let h = 0

  if (delta > 0) {
    if (max === red) {
      h = ((green - blue) / delta) % 6
    } else if (max === green) {
      h = (blue - red) / delta + 2
    } else {
      h = (red - green) / delta + 4
    }

    h = (h * 60 + 360) % 360
  }

  return { h, s: max === 0 ? 0 : delta / max, v: max }
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const sector = (((h % 360) + 360) % 360) / 60
  const chroma = v * s
  const x = chroma * (1 - Math.abs((sector % 2) - 1))
  const base = v - chroma
  const [r, g, b] =
    sector < 1 ? [chroma, x, 0] : sector < 2 ? [x, chroma, 0] : sector < 3 ? [0, chroma, x] : sector < 4 ? [0, x, chroma] : sector < 5 ? [x, 0, chroma] : [chroma, 0, x]

  return { r: clampByte((r + base) * 255), g: clampByte((g + base) * 255), b: clampByte((b + base) * 255) }
}

function hslToHex(h: number, s: number, l: number): string {
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  const value = l + chroma / 2

  return rgbToHex(hsvToRgb({ h, s: value === 0 ? 0 : (2 * (value - l)) / value, v: value }))
}

const gridHues = [0, 22, 42, 62, 95, 140, 168, 188, 215, 250, 285, 320]
const gridColumns = 12

/**
 * The colour grid: one row per hue running from dark to pale, then a row of greys from
 * black to white.
 */
export function colorGrid(): string[][] {
  const steps = Array.from({ length: gridColumns }, (_, index) => index / (gridColumns - 1))
  const rows = gridHues.map((hue) => steps.map((step) => hslToHex(hue, 0.85, 0.12 + step * 0.78)))
  rows.push(steps.map((step) => hslToHex(0, 0, step)))

  return rows
}
