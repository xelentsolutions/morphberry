import { concat, startsWith, viewOf } from './bytes'
import { DamagedFileError, labels, type CleanResult } from './types'

const endOfChain = 0xfffffffe
const propertyStreams = new Set(['\x05SummaryInformation', '\x05DocumentSummaryInformation'])

interface Piece {
  start: number
  length: number
}

export function isOleFile(bytes: Uint8Array): boolean {
  return startsWith(bytes, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')
}

/**
 * Cleans an older Word, Excel or PowerPoint file (.doc, .xls, .ppt). These are small file
 * systems in one file. The two property lists (title, author, company, dates, preview
 * picture) are each replaced with an empty list of the same length, written over the old
 * one, so nothing else in the file has to move.
 */
export function cleanOle(bytes: Uint8Array): CleanResult {
  if (bytes.length < 512 || !isOleFile(bytes)) {
    throw new DamagedFileError()
  }

  const out = bytes.slice()
  const view = viewOf(out)
  const sector = 1 << view.getUint16(30, true)
  const small = 1 << view.getUint16(32, true)
  const cutoff = view.getUint32(56, true)
  const perSector = sector / 4
  const place = (index: number): number => (index + 1) * sector

  // The table of which block follows which is itself spread over blocks listed in the header.
  const tableBlocks: number[] = []

  for (let index = 0; index < 109; index++) {
    tableBlocks.push(view.getUint32(76 + index * 4, true))
  }

  let more = view.getUint32(68, true)

  for (let guard = 0; more < endOfChain && guard < 4096 && place(more) + sector <= out.length; guard++) {
    for (let index = 0; index < perSector - 1; index++) {
      tableBlocks.push(view.getUint32(place(more) + index * 4, true))
    }

    more = view.getUint32(place(more) + sector - 4, true)
  }

  const table: number[] = []

  for (const block of tableBlocks) {
    if (block >= endOfChain || place(block) + sector > out.length) {
      continue
    }

    for (let index = 0; index < perSector; index++) {
      table.push(view.getUint32(place(block) + index * 4, true))
    }
  }

  const follow = (links: number[], first: number): number[] => {
    const chain: number[] = []
    let next = first

    while (next < endOfChain && chain.length <= links.length) {
      chain.push(next)
      next = links[next] ?? endOfChain
    }

    return chain
  }

  const blocks = (first: number): Piece[] =>
    follow(table, first)
      .filter((index) => place(index) + sector <= out.length)
      .map((index) => ({ start: place(index), length: sector }))

  const read = (pieces: Piece[]): Uint8Array => concat(pieces.map((piece) => out.subarray(piece.start, piece.start + piece.length)))

  const directory = read(blocks(view.getUint32(48, true)))
  const entries = viewOf(directory)

  if (directory.length < 128) {
    throw new DamagedFileError()
  }

  // Short streams are packed together inside one shared stream, which belongs to the first entry.
  const shared = blocks(entries.getUint32(116, true))
  const smallLinks = [...new Uint32Array(read(blocks(view.getUint32(60, true))).slice().buffer)]

  const piecesOf = (first: number, size: number): Piece[] => {
    const all =
      size >= cutoff
        ? blocks(first)
        : follow(smallLinks, first).flatMap((index): Piece[] => {
            const within = index * small
            const holder = shared[Math.floor(within / sector)]

            return holder ? [{ start: holder.start + (within % sector), length: small }] : []
          })

    // The last block is usually only partly used.
    const trimmed: Piece[] = []
    let left = size

    for (const piece of all) {
      if (left <= 0) {
        break
      }

      trimmed.push({ start: piece.start, length: Math.min(piece.length, left) })
      left -= piece.length
    }

    return trimmed
  }

  const write = (pieces: Piece[], data: Uint8Array): void => {
    let done = 0

    for (const piece of pieces) {
      out.set(data.subarray(done, done + piece.length), piece.start)
      done += piece.length
    }
  }

  const removed = new Set<string>()

  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const nameLength = entries.getUint16(at + 64, true)

    // Type 2 is a stream; the name is stored two bytes per letter with a closing zero.
    if (directory[at + 66] !== 2 || nameLength < 2 || nameLength > 64) {
      continue
    }

    let name = ''

    for (let index = 0; index < nameLength - 2; index += 2) {
      name += String.fromCharCode(entries.getUint16(at + index, true))
    }

    const pieces = piecesOf(entries.getUint32(at + 116, true), entries.getUint32(at + 120, true))
    const before = read(pieces)

    if (propertyStreams.has(name) && before.length >= 56) {
      // Keep the heading and the list's identity, then say the list holds nothing.
      const after = new Uint8Array(before.length)
      const fields = viewOf(after)
      after.set(before.subarray(0, 24))
      fields.setUint32(24, 1, true)
      after.set(before.subarray(28, 44), 28)
      fields.setUint32(44, 48, true)
      fields.setUint32(48, 8, true)

      if (before.some((byte, index) => byte !== after[index])) {
        removed.add(name.includes('Document') ? labels.company : labels.author)
        removed.add(labels.dates)
        write(pieces, after)
      }
    } else if (name === 'Current User' && before.length >= 28) {
      // PowerPoint notes who last had the file open. The name is overwritten letter by letter.
      const length = viewOf(before).getUint16(20, true)
      const after = before.slice()
      after.fill(0x2d, 28, Math.min(28 + length, after.length))

      // A second copy, two bytes per letter, follows a four-byte version number.
      for (let index = 28 + length + 4; index + 1 < Math.min(28 + length + 4 + length * 2, after.length); index += 2) {
        after[index] = 0x2d
        after[index + 1] = 0
      }

      if (length > 0 && before.some((byte, index) => byte !== after[index])) {
        removed.add(labels.names)
        write(pieces, after)
      }
    }
  }

  return { bytes: out, removed: [...removed] }
}
