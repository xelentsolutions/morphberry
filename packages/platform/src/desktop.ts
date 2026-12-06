import { open, save } from '@tauri-apps/plugin-dialog'
import { readFile, writeFile } from '@tauri-apps/plugin-fs'
import { baseName, extensionsFor, mimeFromName } from './mime'
import type { OpenFilesOptions, OutputFile, PickedFile, PlatformAdapter, SaveResult } from './types'

function joinPath(folder: string, name: string): string {
  const separator = folder.includes('\\') ? '\\' : '/'

  return folder.endsWith(separator) ? folder + name : folder + separator + name
}

export const desktopAdapter: PlatformAdapter = {
  kind: 'desktop',

  async openFiles(options: OpenFilesOptions): Promise<PickedFile[]> {
    const selection = await open({
      multiple: options.multiple ?? false,
      filters: [{ name: 'Supported files', extensions: extensionsFor(options.accept) }],
    })

    if (selection === null) {
      return []
    }

    const paths = Array.isArray(selection) ? selection : [selection]

    return Promise.all(
      paths.map(async (path) => {
        const name = baseName(path)

        return { name, type: mimeFromName(name), bytes: await readFile(path) }
      }),
    )
  },

  async saveFile(file: OutputFile): Promise<SaveResult> {
    const extension = file.name.slice(file.name.lastIndexOf('.') + 1)
    const path = await save({
      defaultPath: file.name,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    })

    if (path === null) {
      return { saved: false }
    }

    await writeFile(path, file.bytes)

    return { saved: true, location: path }
  },

  async saveFiles(files: OutputFile[]): Promise<SaveResult> {
    const folder = await open({ directory: true, title: 'Choose a folder for the exported files' })

    if (folder === null || Array.isArray(folder)) {
      return { saved: false }
    }

    for (const file of files) {
      await writeFile(joinPath(folder, file.name), file.bytes)
    }

    return { saved: true, location: folder }
  },
}
