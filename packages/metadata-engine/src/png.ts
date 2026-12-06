import { ascii, concat, crc32, fromAscii, startsWith, viewOf } from './bytes'
import { buildExif, readExif, type ExifSummary } from './exif'
import { DamagedFileError, labels, type CleanOptions, type CleanResult } from './types'

/** Optional chunks that affect how the picture looks or plays, so they always stay. */
const needed = new Set(['tRNS', 'cHRM', 'gAMA', 'sBIT', 'sRGB', 'bKGD', 'hIST', 'sPLT', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCV', 'cLLI'])

const text = new Set(['tEXt', 'zTXt', 'iTXt'])

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12)
  const view = viewOf(out)
  view.setUint32(0, data.length)
  out.set(fromAscii(type), 4)
  out.set(data, 8)
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)))

  return out
}

export function cleanPng(bytes: Uint8Array, options: CleanOptions): CleanResult {
  if (!startsWith(bytes, '\x89PNG\r\n\x1a\n')) {
    throw new DamagedFileError()
  }

  const view = viewOf(bytes)
  const parts: Uint8Array[] = [bytes.subarray(0, 8)]
  const removed = new Set<string>()
  let exif: ExifSummary | null = null
  let beforePicture: number | null = null
  let at = 8
  let finished = false

  while (at + 12 <= bytes.length) {
    const size = view.getUint32(at)
    const type = ascii(bytes, at + 4, 4)
    const end = at + 12 + size

    if (end > bytes.length) {
      throw new DamagedFileError()
    }

    const whole = bytes.subarray(at, end)
    at = end

    if (type === 'IDAT' && beforePicture === null) {
      beforePicture = parts.length
    }

    if (type === 'eXIf') {
      exif = readExif(whole.subarray(8, 8 + size))
      removed.add(labels.camera)

      if (exif.hasLocation) {
        removed.add(labels.location)
      }
    } else if (text.has(type)) {
      removed.add(labels.comments)
    } else if (type === 'tIME') {
      removed.add(labels.dates)
    } else if (type === 'iCCP' && !options.keepColorProfile) {
      removed.add(labels.profile)
    } else if (type === 'pHYs' && !options.keepResolution) {
      removed.add(labels.resolution)
    } else if (type === 'iCCP' || type === 'pHYs' || needed.has(type) || (type.charCodeAt(0) & 0x20) === 0) {
      // A capital first letter marks a chunk the picture cannot be drawn without.
      parts.push(whole)
    } else {
      removed.add(labels.other)
    }

    if (type === 'IEND') {
      finished = true
      break
    }
  }

  if (!finished) {
    throw new DamagedFileError()
  }

  if (at < bytes.length) {
    removed.add(labels.trailing)
  }

  const replacement = buildExif(options.keepOrientation ? (exif?.orientation ?? null) : null, null)

  if (replacement && beforePicture !== null) {
    parts.splice(beforePicture, 0, chunk('eXIf', replacement))
  }

  return { bytes: concat(parts), removed: [...removed] }
}
