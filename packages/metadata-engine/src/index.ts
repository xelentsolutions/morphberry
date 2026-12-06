import { ascii, startsWith } from './bytes'
import { cleanGif } from './gif'
import { cleanJpeg } from './jpeg'
import { cleanOffice } from './office'
import { cleanOle, isOleFile } from './ole'
import { cleanPdf } from './pdf'
import { cleanPng } from './png'
import { UnsupportedFileError, type CleanOptions, type CleanResult } from './types'
import { cleanContainer, isPhotoContainer } from './video'
import { cleanWebp } from './webp'

export * from './types'

export type FileKind = 'photo' | 'video' | 'pdf' | 'office'

type Format = 'jpeg' | 'png' | 'webp' | 'gif' | 'heif' | 'video' | 'pdf' | 'office' | 'ole'

/** Tells formats apart by their first bytes, which is more reliable than the file name. */
function formatOf(bytes: Uint8Array): Format | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpeg'
  }

  if (startsWith(bytes, '\x89PNG')) {
    return 'png'
  }

  if (startsWith(bytes, 'RIFF') && startsWith(bytes, 'WEBP', 8)) {
    return 'webp'
  }

  if (startsWith(bytes, 'GIF8')) {
    return 'gif'
  }

  if (startsWith(bytes, 'ftyp', 4)) {
    return isPhotoContainer(bytes) ? 'heif' : 'video'
  }

  if (isOleFile(bytes)) {
    return 'ole'
  }

  if (ascii(bytes, 0, 1024).includes('%PDF-')) {
    return 'pdf'
  }

  if (startsWith(bytes, 'PK\x03\x04')) {
    return 'office'
  }

  return null
}

export function kindOf(bytes: Uint8Array): FileKind | null {
  const format = formatOf(bytes)

  if (format === null || format === 'video' || format === 'pdf' || format === 'office') {
    return format
  }

  return format === 'ole' ? 'office' : 'photo'
}

/**
 * Returns a copy of the file with its hidden details removed. Pictures, video and document
 * pages are not re-encoded, so nothing visible changes and no quality is lost.
 */
export async function cleanMetadata(bytes: Uint8Array, options: CleanOptions): Promise<CleanResult> {
  switch (formatOf(bytes)) {
    case 'jpeg':
      return cleanJpeg(bytes, options)
    case 'png':
      return cleanPng(bytes, options)
    case 'webp':
      return cleanWebp(bytes, options)
    case 'gif':
      return cleanGif(bytes, options)
    case 'heif':
    case 'video':
      return cleanContainer(bytes, options)
    case 'ole':
      return cleanOle(bytes)
    case 'pdf':
      return cleanPdf(bytes)
    case 'office':
      return cleanOffice(bytes, options)
    default:
      throw new UnsupportedFileError()
  }
}
