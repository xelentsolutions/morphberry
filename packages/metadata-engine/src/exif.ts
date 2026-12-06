import { viewOf } from './bytes'

type Fraction = [number, number]

export interface Resolution {
  x: Fraction
  y: Fraction
  /** 2 = dots per inch, 3 = dots per centimetre. */
  unit: number
}

export interface ExifSummary {
  /** 1 to 8, as cameras record which way up the photo was taken. */
  orientation: number | null
  resolution: Resolution | null
  hasLocation: boolean
}

const nothing: ExifSummary = { orientation: null, resolution: null, hasLocation: false }

/** Reads the few camera details worth keeping. `tiff` starts at the "II" or "MM" marker. */
export function readExif(tiff: Uint8Array): ExifSummary {
  if (tiff.length < 14) {
    return nothing
  }

  const view = viewOf(tiff)
  const order = view.getUint16(0)
  const little = order === 0x4949

  if (!little && order !== 0x4d4d) {
    return nothing
  }

  const directory = view.getUint32(4, little)

  if (directory + 2 > tiff.length) {
    return nothing
  }

  const count = view.getUint16(directory, little)
  let orientation: number | null = null
  let x: Fraction | null = null
  let y: Fraction | null = null
  let unit = 2
  let hasLocation = false

  for (let index = 0; index < count; index++) {
    const entry = directory + 2 + index * 12

    if (entry + 12 > tiff.length) {
      break
    }

    const tag = view.getUint16(entry, little)

    if (tag === 0x0112) {
      orientation = view.getUint16(entry + 8, little)
    } else if (tag === 0x0128) {
      unit = view.getUint16(entry + 8, little)
    } else if (tag === 0x011a || tag === 0x011b) {
      const at = view.getUint32(entry + 8, little)

      if (at + 8 <= tiff.length) {
        const fraction: Fraction = [view.getUint32(at, little), view.getUint32(at + 4, little)]

        if (tag === 0x011a) {
          x = fraction
        } else {
          y = fraction
        }
      }
    } else if (tag === 0x8825) {
      hasLocation = true
    }
  }

  return {
    orientation: orientation !== null && orientation >= 1 && orientation <= 8 ? orientation : null,
    resolution: x && y && x[1] > 0 && y[1] > 0 ? { x, y, unit } : null,
    hasLocation,
  }
}

/**
 * Writes a tiny replacement holding only the orientation and print resolution. Returns null
 * when there is nothing worth writing: a photo that is already upright needs no orientation.
 */
export function buildExif(orientation: number | null, resolution: Resolution | null): Uint8Array | null {
  const turned = orientation !== null && orientation > 1
  const count = (turned ? 1 : 0) + (resolution ? 3 : 0)

  if (count === 0) {
    return null
  }

  const dataStart = 8 + 2 + count * 12 + 4
  const out = new Uint8Array(dataStart + (resolution ? 16 : 0))
  const view = viewOf(out)
  view.setUint16(0, 0x4949)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, count, true)
  let entry = 10

  const add = (tag: number, type: number, value: number): void => {
    view.setUint16(entry, tag, true)
    view.setUint16(entry + 2, type, true)
    view.setUint32(entry + 4, 1, true)

    if (type === 3) {
      view.setUint16(entry + 8, value, true)
    } else {
      view.setUint32(entry + 8, value, true)
    }

    entry += 12
  }

  // Entries must be written in order of their tag number.
  if (turned) {
    add(0x0112, 3, orientation)
  }

  if (resolution) {
    add(0x011a, 5, dataStart)
    add(0x011b, 5, dataStart + 8)
    add(0x0128, 3, resolution.unit)
    view.setUint32(dataStart, resolution.x[0], true)
    view.setUint32(dataStart + 4, resolution.x[1], true)
    view.setUint32(dataStart + 8, resolution.y[0], true)
    view.setUint32(dataStart + 12, resolution.y[1], true)
  }

  return out
}
