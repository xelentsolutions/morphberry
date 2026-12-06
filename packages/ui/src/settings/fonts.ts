import type { PickedFile } from '@morphberry/platform'
import { computed, reactive, readonly } from 'vue'
import { basicFonts, familyFromFileName, googleFonts, googleFontUrl, isFontFile, maxFontFileBytes } from './fontCatalog'
import { fontStorage } from './fontStorage'

export type SystemFontStatus = 'off' | 'unsupported' | 'needs-permission' | 'loading' | 'ready' | 'denied'

export interface CustomFont {
  id: string
  family: string
  fileName: string
  size: number
}

export interface FontGroup {
  label: string
  fonts: string[]
}

const settingsKey = 'morphberry-font-settings'

const state = reactive({
  google: false,
  system: false,
  systemStatus: 'off' as SystemFontStatus,
  systemFamilies: [] as string[],
  custom: [] as CustomFont[],
})

const faces = new Map<string, FontFace>()
const googleLoads = new Map<string, Promise<void>>()

/** Read-only view of the font settings for pages and tools. */
export const fontSettings = readonly(state)

/** The fonts the text tool may offer, grouped by where they come from. */
export const fontGroups = computed<FontGroup[]>(() => {
  const groups: FontGroup[] = [{ label: 'Basic', fonts: basicFonts }]

  if (state.custom.length > 0) {
    groups.push({ label: 'Your fonts', fonts: state.custom.map((font) => font.family) })
  }

  if (state.google) {
    groups.push({ label: 'Google Fonts', fonts: googleFonts.map((font) => font.family) })
  }

  if (state.system && state.systemFamilies.length > 0) {
    groups.push({ label: 'Installed on this computer', fonts: state.systemFamilies })
  }

  return groups
})

function persist(): void {
  localStorage.setItem(settingsKey, JSON.stringify({ google: state.google, system: state.system }))
}

export function setGoogleFontsEnabled(enabled: boolean): void {
  state.google = enabled
  persist()
}

type LocalFontsWindow = Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }

export function systemFontsSupported(): boolean {
  return typeof (window as LocalFontsWindow).queryLocalFonts === 'function'
}

async function readSystemFonts(): Promise<void> {
  state.systemStatus = 'loading'

  try {
    const fonts = await (window as LocalFontsWindow).queryLocalFonts!()
    const families = [...new Set(fonts.map((font) => font.family))].sort((a, b) => a.localeCompare(b))
    state.systemFamilies = families
    // The browser returns an empty list when the person declines the permission prompt.
    state.systemStatus = families.length > 0 ? 'ready' : 'denied'
  } catch {
    state.systemFamilies = []
    state.systemStatus = 'denied'
  }
}

/** Turning this on asks the browser for permission to list the fonts installed on the computer. */
export async function setSystemFontsEnabled(enabled: boolean): Promise<void> {
  if (!enabled) {
    state.system = false
    state.systemStatus = systemFontsSupported() ? 'off' : 'unsupported'
    persist()

    return
  }

  if (!systemFontsSupported()) {
    state.system = false
    state.systemStatus = 'unsupported'

    return
  }

  state.system = true
  persist()
  await readSystemFonts()
}

export async function enableAllFontSources(): Promise<void> {
  setGoogleFontsEnabled(true)
  await setSystemFontsEnabled(true)
}

async function register(id: string, family: string, bytes: ArrayBuffer): Promise<void> {
  const face = new FontFace(family, bytes)
  await face.load()
  document.fonts.add(face)
  faces.set(id, face)
}

/** Adds an uploaded font file. Throws an Error with a message meant for the person. */
export async function addCustomFont(file: PickedFile): Promise<void> {
  if (!isFontFile(file.name)) {
    throw new Error('Choose a font file ending in .ttf, .otf, .woff or .woff2.')
  }

  if (file.bytes.byteLength > maxFontFileBytes) {
    throw new Error('That font file is larger than 20 MB.')
  }

  const family = familyFromFileName(file.name)
  const bytes = file.bytes.slice().buffer
  const id = `font-${Date.now()}-${Math.round(Math.random() * 1e6)}`

  try {
    await register(id, family, bytes)
  } catch {
    throw new Error(`${file.name} is not a font this browser can read.`)
  }

  // Uploading a font with the same name replaces the earlier one.
  for (const existing of state.custom.filter((font) => font.family === family)) {
    await removeCustomFont(existing.id)
  }

  state.custom.push({ id, family, fileName: file.name, size: file.bytes.byteLength })

  try {
    await fontStorage.save({ id, family, fileName: file.name, bytes })
  } catch {
    throw new Error(`${family} was added, but could not be saved for next time.`)
  }
}

export async function removeCustomFont(id: string): Promise<void> {
  const face = faces.get(id)

  if (face) {
    document.fonts.delete(face)
    faces.delete(id)
  }

  state.custom.splice(
    state.custom.findIndex((font) => font.id === id),
    1,
  )
  await fontStorage.remove(id).catch(() => undefined)
}

function loadGoogleStylesheet(family: string): Promise<void> {
  const font = googleFonts.find((candidate) => candidate.family === family)

  if (!font) {
    return Promise.resolve()
  }

  let pending = googleLoads.get(family)

  if (!pending) {
    pending = new Promise<void>((resolve, reject) => {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = googleFontUrl(font)
      link.onload = () => resolve()
      link.onerror = () => {
        link.remove()
        googleLoads.delete(family)
        reject(new Error(`${family} could not be downloaded. Check your internet connection.`))
      }
      document.head.append(link)
    })
    googleLoads.set(family, pending)
  }

  return pending
}

/**
 * Makes sure a font is ready to draw with before it is applied, so text is measured and
 * exported in the real font rather than a fallback. Throws if a download fails.
 */
export async function ensureFontLoaded(family: string): Promise<void> {
  if (state.google) {
    await loadGoogleStylesheet(family)
  }

  await Promise.all([document.fonts.load(`16px "${family}"`), document.fonts.load(`bold 16px "${family}"`)])
}

let started: Promise<void> | undefined

/** Restores saved settings and uploaded fonts. Safe to call more than once. */
export function initFonts(): Promise<void> {
  started ??= (async () => {
    state.systemStatus = systemFontsSupported() ? 'off' : 'unsupported'

    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as { google?: boolean; system?: boolean }
      state.google = saved.google === true
      state.system = saved.system === true && systemFontsSupported()
    } catch {
      // Unreadable settings fall back to the defaults.
    }

    try {
      for (const font of await fontStorage.all()) {
        try {
          await register(font.id, font.family, font.bytes)
          state.custom.push({ id: font.id, family: font.family, fileName: font.fileName, size: font.bytes.byteLength })
        } catch {
          // A font that no longer loads is skipped rather than blocking the rest.
        }
      }
    } catch {
      // Storage can be unavailable (for example in private browsing); uploads then last one session.
    }

    if (state.system) {
      // Only read the list silently if permission was already given; never prompt at start-up.
      const permission = await navigator.permissions
        .query({ name: 'local-fonts' as PermissionName })
        .then((status) => status.state)
        .catch(() => 'prompt')

      if (permission === 'granted') {
        await readSystemFonts()
      } else {
        state.systemStatus = 'needs-permission'
      }
    }
  })()

  return started
}

/** Asks for permission again after it was needed or declined. Must be called from a click. */
export function retrySystemFonts(): Promise<void> {
  return readSystemFonts()
}
