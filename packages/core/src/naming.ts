/** Splits "photo.final.jpg" into { stem: "photo.final", extension: "jpg" }. */
export function splitFileName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.')

  if (dot <= 0) {
    return { stem: name, extension: '' }
  }

  return { stem: name.slice(0, dot), extension: name.slice(dot + 1).toLowerCase() }
}

/** Builds a predictable export name: "photo.jpg" + "resized" + "png" → "photo-resized.png". */
export function exportFileName(original: string, suffix: string, extension?: string): string {
  const parts = splitFileName(original)
  const ext = extension ?? parts.extension

  return ext ? `${parts.stem}-${suffix}.${ext}` : `${parts.stem}-${suffix}`
}

/** Zero-padded page name so files sort correctly: "doc-page-003.pdf". */
export function pageFileName(original: string, page: number, total: number, extension: string): string {
  const width = Math.max(2, String(total).length)

  return exportFileName(original, `page-${String(page).padStart(width, '0')}`, extension)
}
