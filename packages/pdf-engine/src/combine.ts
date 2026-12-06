import { PDFDocument } from '@cantoo/pdf-lib'
import { throwIfCancelled, type JobContext } from '@morphberry/core'
import { loadPdf } from './split'

export type CombineItem =
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'image'; bytes: Uint8Array; type: 'image/jpeg' | 'image/png' }

/** Builds one PDF from PDFs and images, in the order given. Each image becomes its own page. */
export async function combineToPdf(items: CombineItem[], context?: JobContext): Promise<Uint8Array> {
  const target = await PDFDocument.create()

  for (const [index, item] of items.entries()) {
    if (context) {
      throwIfCancelled(context.signal)
    }

    if (item.kind === 'pdf') {
      const source = await loadPdf(item.bytes)
      const pages = await target.copyPages(source, source.getPageIndices())
      pages.forEach((page) => target.addPage(page))
    } else {
      const image =
        item.type === 'image/jpeg' ? await target.embedJpg(item.bytes) : await target.embedPng(item.bytes)
      const page = target.addPage([image.width, image.height])
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
    }

    context?.progress((index + 1) / items.length)
  }

  return target.save()
}
