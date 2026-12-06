import { ascii, viewOf } from './bytes'

/** One labelled block in an MP4, MOV, HEIC or AVIF file. */
export interface Box {
  type: string
  start: number
  /** Where the contents begin, after the size and name. */
  body: number
  end: number
}

/** Lists the boxes that sit side by side between two positions. Stops quietly at anything odd. */
export function readBoxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const view = viewOf(bytes)
  const found: Box[] = []
  let at = from

  while (at + 8 <= to) {
    let size = view.getUint32(at)
    let header = 8

    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) {
      size = to - at
    }

    if (size < header || at + size > to) {
      break
    }

    found.push({ type: ascii(bytes, at + 4, 4), start: at, body: at + header, end: at + size })
    at += size
  }

  return found
}
