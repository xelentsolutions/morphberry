import { PDFDocument } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { combineToPdf } from './combine'

async function samplePdf(widths: number[]): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  widths.forEach((width) => document.addPage([width, 300]))

  return document.save()
}

// 1×1 transparent PNG.
const png = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

describe('combineToPdf', () => {
  it('keeps the order of PDFs and images', async () => {
    const combined = await combineToPdf([
      { kind: 'pdf', bytes: await samplePdf([210, 220]) },
      { kind: 'image', bytes: png, type: 'image/png' },
      { kind: 'pdf', bytes: await samplePdf([230]) },
    ])

    const document = await PDFDocument.load(combined)
    expect(document.getPages().map((page) => page.getWidth())).toEqual([210, 220, 1, 230])
  })
})
