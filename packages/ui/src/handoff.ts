import type { PickedFile } from '@morphberry/platform'

/**
 * Lets one screen pass files to the next. The home page uses it: a person drops a file
 * there, picks a tool, and the tool opens with that file already loaded.
 */
let waiting: PickedFile[] = []

export function handOffFiles(files: PickedFile[]): void {
  waiting = files
}

/**
 * Collects the files left for a tool, if it can open them. They are handed over once:
 * a second call returns nothing.
 */
export function takeHandedOffFiles(accept: string[], multiple: boolean): PickedFile[] {
  const usable = waiting.filter((file) => accept.includes(file.type))

  if (usable.length === 0) {
    return []
  }

  waiting = []

  return multiple ? usable : usable.slice(0, 1)
}
