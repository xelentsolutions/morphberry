import { concat, fromAscii, startsWith } from './bytes'
import { buildExif, readExif, type ExifSummary } from './exif'
import { DamagedFileError, labels, type CleanOptions, type CleanResult } from './types'

/**
 * Removes hidden details from a JPEG without touching the picture itself: the file is a list
 * of labelled sections, and only the sections that describe the photo are dropped.
 */
export function cleanJpeg(bytes: Uint8Array, options: CleanOptions): CleanResult {
  const length = bytes.length

  if (length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new DamagedFileError()
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 2)]
  const removed = new Set<string>()
  let exif = null as ExifSummary | null
  let hasDensity = false
  let insertAt = 1
  let at = 2
  let finished = false

  while (at + 1 < length) {
    if (bytes[at] !== 0xff) {
      break
    }

    // Any number of 0xFF bytes may pad the gap before a section.
    while (bytes[at + 1] === 0xff) {
      at++
    }

    const marker = bytes[at + 1]!

    if (marker === 0xd9) {
      parts.push(bytes.subarray(at, at + 2))
      at += 2
      finished = true
      break
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(at, at + 2))
      at += 2
      continue
    }

    if (at + 4 > length) {
      break
    }

    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!)

    if (end > length) {
      break
    }

    if (marker === 0xda) {
      // The picture data follows and runs until the next real marker.
      let scan = end

      while (scan + 1 < length) {
        const next = bytes[scan + 1]!

        if (bytes[scan] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) {
          break
        }

        scan++
      }

      if (scan + 1 >= length) {
        scan = length
      }

      parts.push(bytes.subarray(at, scan))
      at = scan
      continue
    }

    const payload = bytes.subarray(at + 4, end)

    if (marker === 0xe0 && startsWith(payload, 'JFIF\0') && payload.length >= 14) {
      let section = bytes.slice(at, end)

      if (section[16]! * section[17]! > 0) {
        section = section.slice(0, 18)
        section[2] = 0
        section[3] = 16
        section[16] = 0
        section[17] = 0
        removed.add(labels.thumbnail)
      }

      if (section[11] !== 0) {
        if (options.keepResolution) {
          hasDensity = true
        } else {
          section.set([0, 0, 1, 0, 1], 11)
          removed.add(labels.resolution)
        }
      }

      parts.push(section)

      if (parts.length === 2) {
        insertAt = 2
      }
    } else if (marker === 0xe0) {
      removed.add(startsWith(payload, 'JFXX\0') ? labels.thumbnail : labels.other)
    } else if (marker === 0xe1 && startsWith(payload, 'Exif\0\0')) {
      // A file can hold more than one of these; the first one that says something wins.
      const found = readExif(payload.subarray(6))
      exif = {
        orientation: exif?.orientation ?? found.orientation,
        resolution: exif?.resolution ?? found.resolution,
        hasLocation: found.hasLocation,
      }
      removed.add(labels.camera)

      if (found.hasLocation) {
        removed.add(labels.location)
      }
    } else if (marker === 0xe1 && startsWith(payload, 'http://ns.adobe.com/x')) {
      removed.add(labels.history)
    } else if (marker === 0xe2 && startsWith(payload, 'ICC_PROFILE\0')) {
      if (options.keepColorProfile) {
        parts.push(bytes.subarray(at, end))
      } else {
        removed.add(labels.profile)
      }
    } else if (marker === 0xed) {
      removed.add(labels.captions)
    } else if (marker === 0xfe) {
      removed.add(labels.comments)
    } else if (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) {
      removed.add(labels.other)
    } else {
      // Everything else is needed to draw the picture. That includes the Adobe section (0xEE),
      // which says how the colours are stored.
      parts.push(bytes.subarray(at, end))
    }

    at = end
  }

  if (!finished) {
    // The file ends oddly; keep whatever is left so the picture is no worse than before.
    parts.push(bytes.subarray(at))
  } else if (at < length) {
    // Phones append things here: a short video for "live" photos, or extra copies of the picture.
    removed.add(labels.trailing)
  }

  const replacement = buildExif(
    options.keepOrientation ? (exif?.orientation ?? null) : null,
    options.keepResolution && !hasDensity ? (exif?.resolution ?? null) : null,
  )

  if (replacement) {
    const size = replacement.length + 8
    parts.splice(insertAt, 0, concat([Uint8Array.of(0xff, 0xe1, size >> 8, size & 0xff), fromAscii('Exif\0\0'), replacement]))
  }

  return { bytes: concat(parts), removed: [...removed] }
}
