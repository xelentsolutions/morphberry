/** Fonts that ship with practically every computer, so they need no download or permission. */
export const basicFonts = ['Arial', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New', 'Impact']

export interface GoogleFont {
  family: string
  /** Whether Google publishes a bold (700) weight; otherwise the browser thickens the regular one. */
  bold: boolean
}

/** A hand-picked set of popular Google Fonts. The full catalogue would need an API key. */
export const googleFonts: GoogleFont[] = [
  { family: 'Roboto', bold: true },
  { family: 'Open Sans', bold: true },
  { family: 'Lato', bold: true },
  { family: 'Montserrat', bold: true },
  { family: 'Poppins', bold: true },
  { family: 'Inter', bold: true },
  { family: 'Nunito', bold: true },
  { family: 'Raleway', bold: true },
  { family: 'Rubik', bold: true },
  { family: 'Work Sans', bold: true },
  { family: 'Quicksand', bold: true },
  { family: 'Oswald', bold: true },
  { family: 'Ubuntu', bold: true },
  { family: 'Merriweather', bold: true },
  { family: 'Playfair Display', bold: true },
  { family: 'Libre Baskerville', bold: true },
  { family: 'Roboto Slab', bold: true },
  { family: 'Roboto Mono', bold: true },
  { family: 'Inconsolata', bold: true },
  { family: 'Dancing Script', bold: true },
  { family: 'Caveat', bold: true },
  { family: 'Comfortaa', bold: true },
  { family: 'Bebas Neue', bold: false },
  { family: 'Anton', bold: false },
  { family: 'Lobster', bold: false },
  { family: 'Pacifico', bold: false },
  { family: 'Abril Fatface', bold: false },
  { family: 'Permanent Marker', bold: false },
  { family: 'Righteous', bold: false },
  { family: 'Great Vibes', bold: false },
]

export const fontFileExtensions = ['ttf', 'otf', 'woff', 'woff2']
export const maxFontFileBytes = 20 * 1024 * 1024

export function googleFontUrl(font: GoogleFont): string {
  const family = font.family.trim().replace(/\s+/g, '+')

  return `https://fonts.googleapis.com/css2?family=${family}${font.bold ? ':wght@400;700' : ''}&display=swap`
}

export function isFontFile(fileName: string): boolean {
  const extension = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()

  return fileName.includes('.') && fontFileExtensions.includes(extension)
}

/** Font name shown in the picker, taken from the file name: "My_Font-Bold.ttf" → "My Font Bold". */
export function familyFromFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const stem = dot >= 0 ? fileName.slice(0, dot) : fileName
  // Quotes and backslashes would break the CSS font-family value the name is used in.
  const cleaned = stem.replace(/["'\\]/g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()

  return cleaned || 'Custom font'
}
