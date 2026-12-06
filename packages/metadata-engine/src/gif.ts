import { ascii, concat, startsWith } from './bytes'
import { DamagedFileError, labels, type CleanOptions, type CleanResult } from './types'

/** Extensions that make an animation loop; without them it would play once and stop. */
const looping = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0'])

export function cleanGif(bytes: Uint8Array, options: CleanOptions): CleanResult {
  if (bytes.length < 13 || !(startsWith(bytes, 'GIF87a') || startsWith(bytes, 'GIF89a'))) {
    throw new DamagedFileError()
  }

  const colorTable = (packed: number): number => (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0)

  /** Data is stored as a run of short blocks, each starting with its length, ending with a zero. */
  const afterBlocks = (start: number): number => {
    let at = start

    while (at < bytes.length && bytes[at] !== 0) {
      at += bytes[at]! + 1
    }

    if (at >= bytes.length) {
      throw new DamagedFileError()
    }

    return at + 1
  }

  let at = 13 + colorTable(bytes[10]!)
  const parts: Uint8Array[] = [bytes.subarray(0, at)]
  const removed = new Set<string>()
  let finished = false

  while (at < bytes.length) {
    const kind = bytes[at]

    if (kind === 0x3b) {
      parts.push(bytes.subarray(at, at + 1))
      at++
      finished = true
      break
    }

    if (kind === 0x2c) {
      if (at + 10 > bytes.length) {
        throw new DamagedFileError()
      }

      const end = afterBlocks(at + 10 + colorTable(bytes[at + 9]!) + 1)
      parts.push(bytes.subarray(at, end))
      at = end
    } else if (kind === 0x21) {
      const label = bytes[at + 1]
      const end = afterBlocks(at + 2)
      const name = label === 0xff ? ascii(bytes, at + 3, 11) : ''

      if (label === 0xfe) {
        removed.add(labels.comments)
      } else if (label !== 0xff || looping.has(name)) {
        parts.push(bytes.subarray(at, end))
      } else if (name === 'ICCRGBG1012') {
        if (options.keepColorProfile) {
          parts.push(bytes.subarray(at, end))
        } else {
          removed.add(labels.profile)
        }
      } else {
        removed.add(name.startsWith('XMP Data') ? labels.history : labels.other)
      }

      at = end
    } else {
      throw new DamagedFileError()
    }
  }

  if (!finished) {
    throw new DamagedFileError()
  }

  if (at < bytes.length) {
    removed.add(labels.trailing)
  }

  return { bytes: concat(parts), removed: [...removed] }
}
