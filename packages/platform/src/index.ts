import { browserAdapter } from './browser'
import type { PlatformAdapter } from './types'

export { fileToPicked } from './browser'
export * from './mime'
export * from './types'

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

let cached: PlatformAdapter | undefined

/** Returns the adapter for the current shell; the desktop one is loaded only inside Tauri. */
export async function getPlatform(): Promise<PlatformAdapter> {
  if (!cached) {
    cached = isDesktop() ? (await import('./desktop')).desktopAdapter : browserAdapter
  }

  return cached
}
