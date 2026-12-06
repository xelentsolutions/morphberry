import { PDFDocument } from '@cantoo/pdf-lib'
import { assertFileSize, assertPageCount, throwIfCancelled, type JobContext } from '@morphberry/core'

export class EncryptedPdfError extends Error {
  constructor() {
    super('This PDF is password-protected. Remove the password and try again.')
    this.name = 'EncryptedPdfError'
  }
}

export class InvalidPdfError extends Error {
  constructor() {
    super('This file is not a valid PDF or is damaged.')
    this.name = 'InvalidPdfError'
  }
}

export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  assertFileSize(bytes.byteLength)

  let document: PDFDocument

  try {
    document = await PDFDocument.load(bytes)
  } catch (error) {
    if (error instanceof Error && /encrypt/i.test(error.message)) {
      throw new EncryptedPdfError()
    }

    throw new InvalidPdfError()
  }

  if (document.isEncrypted) {
    throw new EncryptedPdfError()
  }

  assertPageCount(document.getPageCount())

  return document
}

export async function countPages(bytes: Uint8Array): Promise<number> {
  return (await loadPdf(bytes)).getPageCount()
}

/** Splits a PDF into one single-page PDF per page, in page order. */
export async function splitPdf(bytes: Uint8Array, context?: JobContext): Promise<Uint8Array[]> {
  const source = await loadPdf(bytes)
  const total = source.getPageCount()
  const pages: Uint8Array[] = []

  for (let index = 0; index < total; index++) {
    if (context) {
      throwIfCancelled(context.signal)
    }

    const target = await PDFDocument.create()
    const [page] = await target.copyPages(source, [index])
    target.addPage(page)
    pages.push(await target.save())
    context?.progress((index + 1) / total)
  }

  return pages
}
