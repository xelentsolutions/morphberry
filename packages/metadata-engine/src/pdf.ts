import { PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib'
import { DamagedFileError, labels, UnsupportedFileError, type CleanResult } from './types'

const described: [string[], string][] = [
  [['Title', 'Author', 'Subject', 'Keywords'], labels.author],
  [['Creator', 'Producer'], labels.software],
  [['CreationDate', 'ModDate'], labels.dates],
]

/**
 * Removes the document properties (title, author, software, dates) and the hidden XML
 * description from a PDF. The pages are not changed. The PDF is written out fresh, which also
 * drops earlier saved versions of those properties that some editors leave inside the file.
 */
export async function cleanPdf(bytes: Uint8Array): Promise<CleanResult> {
  let document: PDFDocument

  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    if (error instanceof Error && /encrypt/i.test(error.message)) {
      throw new UnsupportedFileError('This PDF is password-protected. Remove the password and try again.')
    }

    throw new DamagedFileError()
  }

  if (document.isEncrypted) {
    throw new UnsupportedFileError('This PDF is password-protected. Remove the password and try again.')
  }

  const context = document.context
  const removed = new Set<string>()
  const info = context.trailerInfo.Info
  const properties = info instanceof PDFRef ? context.lookup(info) : info

  if (properties instanceof PDFDict) {
    for (const [names, label] of described) {
      if (names.some((name) => properties.has(PDFName.of(name)))) {
        removed.add(label)
      }
    }

    if (removed.size === 0 && properties.keys().length > 0) {
      removed.add(labels.custom)
    }
  }

  if (info instanceof PDFRef) {
    context.delete(info)
  }

  context.trailerInfo.Info = undefined

  const metadata = PDFName.of('Metadata')
  const pieceInfo = PDFName.of('PieceInfo')

  // The same kinds of note can hang off any page or picture, not only the document itself.
  for (const [, object] of context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFDict ? object : object instanceof PDFStream ? object.dict : null

    if (!dict) {
      continue
    }

    if (dict.has(metadata)) {
      const target = dict.get(metadata)

      if (target instanceof PDFRef) {
        context.delete(target)
      }

      dict.delete(metadata)
      removed.add(labels.history)
    }

    if (dict.has(pieceInfo)) {
      dict.delete(pieceInfo)
      removed.add(labels.other)
    }
  }

  return { bytes: await document.save({ updateFieldAppearances: false }), removed: [...removed] }
}
