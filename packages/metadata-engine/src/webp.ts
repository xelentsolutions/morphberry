import { ascii, concat, fromAscii, startsWith, viewOf } from './bytes'
import { buildExif, readExif, type ExifSummary } from './exif'
import { DamagedFileError, labels, type CleanOptions, type CleanResult } from './types'

const picture = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF'])

function chunk(type: string, data: Uint8Array): Uint8Array {
  // Chunks are padded to an even length.
  const out = new Uint8Array(8 + data.length + (data.length & 1))
  out.set(fromAscii(type), 0)
  viewOf(out).setUint32(4, data.length, true)
  out.set(data, 8)

  return out
}

export function cleanWebp(bytes: Uint8Array, options: CleanOptions): CleanResult {
  if (bytes.length < 12 || !startsWith(bytes, 'RIFF') || !startsWith(bytes, 'WEBP', 8)) {
    throw new DamagedFileError()
  }

  const view = viewOf(bytes)
  const parts: Uint8Array[] = []
  const removed = new Set<string>()
  let exif: ExifSummary | null = null
  let header: Uint8Array | null = null
  let at = 12

  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at, 4)
    const size = view.getUint32(at + 4, true)

    if (at + 8 + size > bytes.length) {
      throw new DamagedFileError()
    }

    const data = bytes.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size & 1)

    if (type === 'VP8X') {
      header = chunk(type, data)
      parts.push(header)
    } else if (type === 'EXIF') {
      exif = readExif(startsWith(data, 'Exif\0\0') ? data.subarray(6) : data)
      removed.add(labels.camera)

      if (exif.hasLocation) {
        removed.add(labels.location)
      }
    } else if (type === 'XMP ') {
      removed.add(labels.history)
    } else if (type === 'ICCP' && !options.keepColorProfile) {
      removed.add(labels.profile)
    } else if (type === 'ICCP' || picture.has(type)) {
      parts.push(chunk(type, data))
    } else {
      removed.add(labels.other)
    }
  }

  if (header) {
    // The first chunk lists which extras the file holds; it has to match what is left.
    let flags = header[8]! & ~0x0c

    if (!options.keepColorProfile) {
      flags &= ~0x20
    }

    const replacement = buildExif(options.keepOrientation ? (exif?.orientation ?? null) : null, null)

    if (replacement) {
      parts.push(chunk('EXIF', replacement))
      flags |= 0x08
    }

    header[8] = flags
  }

  const body = concat(parts)
  const start = new Uint8Array(12)
  start.set(fromAscii('RIFF'), 0)
  viewOf(start).setUint32(4, body.length + 4, true)
  start.set(fromAscii('WEBP'), 8)

  return { bytes: concat([start, body]), removed: [...removed] }
}
