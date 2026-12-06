import { assertPixelCount } from '@morphberry/core'
import * as pdfjs from 'pdfjs-dist'

/** Must be called once by the host app with the bundled worker URL. */
export function configurePdfWorker(workerSrc: string): void {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
}

export interface PdfPreview {
  pageCount: number
  /** Renders a 1-based page into the canvas, scaled to the given CSS width. */
  renderPage(page: number, canvas: HTMLCanvasElement, width: number): Promise<void>
  /** Renders a 1-based page to a new canvas; scale 1 is 72 DPI. */
  renderPageAtScale(page: number, scale: number): Promise<HTMLCanvasElement>
  destroy(): Promise<void>
}

export async function openPdfPreview(bytes: Uint8Array): Promise<PdfPreview> {
  // PDF.js transfers the buffer to its worker, so hand it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() })
  const pdf = await task.promise

  return {
    pageCount: pdf.numPages,

    async renderPage(pageNumber, canvas, width) {
      const page = await pdf.getPage(pageNumber)
      const base = page.getViewport({ scale: 1 })
      const ratio = globalThis.devicePixelRatio || 1
      const viewport = page.getViewport({ scale: (width / base.width) * ratio })

      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.width = `${Math.floor(viewport.width / ratio)}px`
      canvas.style.height = `${Math.floor(viewport.height / ratio)}px`

      await page.render({ canvas, viewport }).promise
    },

    async renderPageAtScale(pageNumber, scale) {
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale })
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      assertPixelCount(canvas.width, canvas.height)

      // PDF pages have no background of their own, so paint white first.
      const context = canvas.getContext('2d')!
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)

      await page.render({ canvas, canvasContext: context, viewport }).promise

      return canvas
    },

    destroy: () => task.destroy(),
  }
}
