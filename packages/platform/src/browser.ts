import { mimeFromName } from './mime'
import type { OpenFilesOptions, OutputFile, PickedFile, PlatformAdapter, SaveResult } from './types'

export async function fileToPicked(file: File): Promise<PickedFile> {
  return {
    name: file.name,
    // Some kinds of file, such as .psd, arrive with no type; the file name settles it.
    type: file.type || mimeFromName(file.name),
    bytes: new Uint8Array(await file.arrayBuffer()),
  }
}

function download(file: OutputFile): void {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const browserAdapter: PlatformAdapter = {
  kind: 'browser',

  openFiles(options: OpenFilesOptions): Promise<PickedFile[]> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = options.accept.join(',')
      input.multiple = options.multiple ?? false
      input.addEventListener('change', () => {
        Promise.all([...(input.files ?? [])].map(fileToPicked)).then(resolve, reject)
      })
      input.addEventListener('cancel', () => resolve([]))
      input.click()
    })
  },

  async saveFile(file: OutputFile): Promise<SaveResult> {
    download(file)

    return { saved: true }
  },

  async saveFiles(files: OutputFile[]): Promise<SaveResult> {
    for (const file of files) {
      download(file)
      // Browsers drop rapid consecutive downloads without a short gap.
      await new Promise((resolve) => setTimeout(resolve, 150))
    }

    return { saved: files.length > 0 }
  },
}
