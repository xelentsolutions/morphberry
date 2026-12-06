import { describe, expect, it } from 'vitest'
import { familyFromFileName, googleFontUrl, googleFonts, isFontFile } from './fontCatalog'

describe('font catalogue helpers', () => {
  it('builds Google Fonts URLs with and without a bold weight', () => {
    expect(googleFontUrl({ family: 'Open Sans', bold: true })).toBe(
      'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;700&display=swap',
    )
    expect(googleFontUrl({ family: 'Lobster', bold: false })).toBe(
      'https://fonts.googleapis.com/css2?family=Lobster&display=swap',
    )
  })

  it('accepts only font file extensions', () => {
    expect(isFontFile('Brand.TTF')).toBe(true)
    expect(isFontFile('brand.woff2')).toBe(true)
    expect(isFontFile('photo.png')).toBe(false)
    expect(isFontFile('ttf')).toBe(false)
  })

  it('derives a readable family name from a file name', () => {
    expect(familyFromFileName('My_Font-Bold.ttf')).toBe('My Font Bold')
    expect(familyFromFileName('Quote"s\'.otf')).toBe('Quotes')
    expect(familyFromFileName('.ttf')).toBe('Custom font')
  })

  it('lists each Google font once', () => {
    const families = googleFonts.map((font) => font.family)
    expect(new Set(families).size).toBe(families.length)
  })
})
