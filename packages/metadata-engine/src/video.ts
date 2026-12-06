import { readBoxes } from './boxes'
import { ascii, fromAscii } from './bytes'
import { cleanHeifItems } from './heif'
import { DamagedFileError, labels, type CleanOptions, type CleanResult } from './types'

/** Photo formats (HEIC, AVIF) that share the video file layout. */
const photoBrands = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'])

const containers = new Set(['moov', 'trak', 'mdia'])
const dated = new Set(['mvhd', 'tkhd', 'mdhd'])
const blank = fromAscii('free')

export function isPhotoContainer(bytes: Uint8Array): boolean {
  return photoBrands.has(ascii(bytes, 8, 4))
}

/**
 * Cleans an MP4 or MOV video, or a HEIC or AVIF photo. Nothing is moved or re-encoded: each
 * block of hidden details is blanked where it sits, so every position recorded inside the
 * file stays correct and the result is the same size as the original.
 */
export function cleanContainer(bytes: Uint8Array, options: CleanOptions): CleanResult {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== 'ftyp') {
    throw new DamagedFileError()
  }

  const photo = isPhotoContainer(bytes)
  const out = bytes.slice()
  const removed = new Set<string>()

  const walk = (from: number, to: number, depth: number): void => {
    for (const box of readBoxes(out, from, to)) {
      if (containers.has(box.type)) {
        walk(box.body, box.end, depth + 1)
      } else if (box.type === 'udta' || (box.type === 'uuid' && depth === 0) || (box.type === 'meta' && !(photo && depth === 0))) {
        const body = out.subarray(box.body, box.end)
        const words = ascii(body, 0, Math.min(body.length, 4096))

        // Phones store where the video was filmed under these two names.
        if (words.includes('\xa9xyz') || words.includes('location')) {
          removed.add(labels.location)
        }

        removed.add(labels.device)
        out.set(blank, box.start + 4)
        body.fill(0)
      } else if (dated.has(box.type) && box.end - box.body >= 20) {
        // Version 1 boxes hold longer dates than version 0 ones.
        const dates = out.subarray(box.body + 4, box.body + 4 + (out[box.body] === 1 ? 16 : 8))

        if (dates.some((byte) => byte !== 0)) {
          removed.add(labels.dates)
          dates.fill(0)
        }
      }
    }
  }

  walk(0, out.length, 0)

  if (photo) {
    // In a photo the top-level "meta" box describes the picture itself, so it is kept and
    // only the camera details and editing notes it points to are blanked.
    cleanHeifItems(out, removed, options)
  }

  return { bytes: out, removed: [...removed] }
}
