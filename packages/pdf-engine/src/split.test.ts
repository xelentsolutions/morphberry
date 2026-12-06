import { PDFDocument } from '@cantoo/pdf-lib'
import { JobCancelledError } from '@morphberry/core'
import { describe, expect, it } from 'vitest'
import { countPages, InvalidPdfError, splitPdf } from './split'

async function samplePdf(pages: number): Promise<Uint8Array> {
  const document = await PDFDocument.create()

  for (let index = 0; index < pages; index++) {
    document.addPage([200 + index, 300])
  }

  return document.save()
}

describe('splitPdf', () => {
  it('produces one single-page PDF per page, in order', async () => {
    const progress: number[] = []
    const parts = await splitPdf(await samplePdf(3), {
      signal: new AbortController().signal,
      progress: (fraction) => progress.push(fraction),
    })

    expect(parts).toHaveLength(3)
    expect(progress.at(-1)).toBe(1)

    for (const [index, part] of parts.entries()) {
      const document = await PDFDocument.load(part)
      expect(document.getPageCount()).toBe(1)
      expect(document.getPage(0).getWidth()).toBe(200 + index)
    }
  })

  it('counts pages', async () => {
    expect(await countPages(await samplePdf(5))).toBe(5)
  })

  it('rejects files that are not PDFs', async () => {
    await expect(splitPdf(new TextEncoder().encode('not a pdf'))).rejects.toBeInstanceOf(InvalidPdfError)
  })

  it('stops when cancelled', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      splitPdf(await samplePdf(2), { signal: controller.signal, progress: () => {} }),
    ).rejects.toBeInstanceOf(JobCancelledError)
  })
})
