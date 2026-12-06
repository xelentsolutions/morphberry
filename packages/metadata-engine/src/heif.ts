import { readBoxes } from './boxes'
import { ascii, concat, fromAscii, viewOf } from './bytes'
import { buildExif, readExif } from './exif'
import { labels, type CleanOptions } from './types'

interface Piece {
  start: number
  length: number
}

/** Camera details that say nothing at all: a valid but empty list. */
const emptyDetails = Uint8Array.of(0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0)

/**
 * Blanks the camera details and editing notes inside a HEIC or AVIF photo. These files keep
 * a table of where each part sits, so the parts are overwritten in place rather than cut out:
 * the table stays right and the picture data is never touched. `out` is changed directly.
 */
export function cleanHeifItems(out: Uint8Array, removed: Set<string>, options: CleanOptions): void {
  const view = viewOf(out)
  const meta = readBoxes(out, 0, out.length).find((box) => box.type === 'meta')

  if (!meta) {
    return
  }

  const inner = readBoxes(out, meta.body + 4, meta.end)
  const list = inner.find((box) => box.type === 'iinf')
  const places = inner.find((box) => box.type === 'iloc')
  const inline = inner.find((box) => box.type === 'idat')

  // Which numbered parts hold details rather than picture data.
  const kinds = new Map<number, 'camera' | 'notes'>()

  if (list) {
    for (const entry of readBoxes(out, list.body + (out[list.body] === 0 ? 6 : 8), list.end)) {
      const version = out[entry.body]!

      if (entry.type !== 'infe' || version < 2) {
        continue
      }

      const wide = version > 2
      const id = wide ? view.getUint32(entry.body + 4) : view.getUint16(entry.body + 4)
      const type = ascii(out, entry.body + (wide ? 10 : 8), 4)

      if (type === 'Exif') {
        kinds.set(id, 'camera')
      } else if (type === 'mime' || type === 'uri ') {
        kinds.set(id, 'notes')
      }
    }
  }

  if (places && kinds.size > 0) {
    let at = places.body
    const version = out[at]!
    const offsetSize = out[at + 4]! >> 4
    const lengthSize = out[at + 4]! & 15
    const baseSize = out[at + 5]! >> 4
    const indexSize = version > 0 ? out[at + 5]! & 15 : 0
    at += 6

    const read = (size: number): number => {
      let value = 0

      for (let index = 0; index < size; index++) {
        value = value * 256 + (out[at++] ?? 0)
      }

      return value
    }

    const count = read(version < 2 ? 2 : 4)

    for (let item = 0; item < count && at < places.end; item++) {
      const id = read(version < 2 ? 2 : 4)
      const method = version > 0 ? read(2) & 15 : 0
      read(2)
      const base = read(baseSize)
      const extents = read(2)
      const pieces: Piece[] = []

      for (let extent = 0; extent < extents; extent++) {
        read(indexSize)
        const offset = read(offsetSize)
        const length = read(lengthSize)
        // Method 1 counts from the small inline store; method 2 points at another part.
        const start = (method === 1 ? (inline?.body ?? 0) : 0) + base + offset

        if (method !== 2 && length > 0 && start + length <= out.length) {
          pieces.push({ start, length })
        }
      }

      const kind = kinds.get(id)

      if (kind && pieces.length > 0) {
        blank(out, pieces, kind, removed, options)
      }
    }
  }

  if (!options.keepColorProfile) {
    const properties = inner.find((box) => box.type === 'iprp')
    const store = properties && readBoxes(out, properties.body, properties.end).find((box) => box.type === 'ipco')

    for (const box of store ? readBoxes(out, store.body, store.end) : []) {
      const form = ascii(out, box.body, 4)

      // Only embedded profiles go; the short colour codes are needed to decode the picture.
      if (box.type === 'colr' && (form === 'prof' || form === 'rICC')) {
        out.set(fromAscii('free'), box.start + 4)
        out.fill(0, box.body, box.end)
        removed.add(labels.profile)
      }
    }
  }
}

function blank(out: Uint8Array, pieces: Piece[], kind: 'camera' | 'notes', removed: Set<string>, options: CleanOptions): void {
  const before = concat(pieces.map((piece) => out.subarray(piece.start, piece.start + piece.length)))
  const after = new Uint8Array(before.length)

  if (kind === 'notes') {
    // Spaces make an empty note that every reader accepts.
    after.fill(0x20)
  } else {
    // The details start after a four-byte number saying how far in they begin.
    const details = readExif(before.length >= 4 ? before.subarray(4 + viewOf(before).getUint32(0)) : before)
    const kept = buildExif(options.keepOrientation ? details.orientation : null, null) ?? emptyDetails

    if (after.length >= kept.length + 4) {
      after.set(kept, 4)
    }

    if (details.hasLocation) {
      removed.add(labels.location)
    }
  }

  if (before.every((byte, index) => byte === after[index])) {
    return
  }

  removed.add(kind === 'camera' ? labels.camera : labels.history)
  let done = 0

  for (const piece of pieces) {
    out.set(after.subarray(done, done + piece.length), piece.start)
    done += piece.length
  }
}
