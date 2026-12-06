import { describe, expect, it } from 'vitest'
import { baseName, extensionsFor, mimeFromName } from './mime'

describe('mime helpers', () => {
  it('maps MIME types to extensions', () => {
    expect(extensionsFor(['image/jpeg', 'application/pdf'])).toEqual(['jpg', 'jpeg', 'pdf'])
    expect(extensionsFor(['.ttf', 'font/woff2'])).toEqual(['ttf', 'woff2'])
  })

  it('detects MIME type from a file name', () => {
    expect(mimeFromName('Scan.PDF')).toBe('application/pdf')
    expect(mimeFromName('unknown.xyz')).toBe('application/octet-stream')
    expect(mimeFromName('Poster.PSD')).toBe('image/vnd.adobe.photoshop')
  })

  it('extracts base names from Windows and POSIX paths', () => {
    expect(baseName('C:\\Users\\me\\photo.png')).toBe('photo.png')
    expect(baseName('/home/me/photo.png')).toBe('photo.png')
  })
})
