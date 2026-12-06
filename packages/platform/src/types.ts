export interface PickedFile {
  name: string
  type: string
  bytes: Uint8Array
}

export interface OpenFilesOptions {
  /** Accepted MIME types or dotted extensions, e.g. ["image/png", "application/pdf", ".ttf"]. */
  accept: string[]
  multiple?: boolean
}

export interface OutputFile {
  name: string
  type: string
  bytes: Uint8Array
}

export interface SaveResult {
  saved: boolean
  /** Where the file went, when the platform can tell. */
  location?: string
}

export interface PlatformAdapter {
  readonly kind: 'browser' | 'desktop'
  openFiles(options: OpenFilesOptions): Promise<PickedFile[]>
  saveFile(file: OutputFile): Promise<SaveResult>
  /** Saves several files; desktop asks for one folder, browser downloads each. */
  saveFiles(files: OutputFile[]): Promise<SaveResult>
}
