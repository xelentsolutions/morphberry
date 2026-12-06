import type { BackendPreference } from './messages'
import type { Backend } from './models'
import type { RestoreModelSpec } from './restoreModels'

export type RestoreRequest =
  | { type: 'load'; id: number; model: RestoreModelSpec; baseUrl: string; backend: BackendPreference }
  | {
      type: 'run'
      id: number
      pixels: ArrayBuffer
      width: number
      height: number
      /** How many times larger the result should be. Must divide the model's own scale. Defaults to 1. */
      outScale?: number
    }

export type RestoreResponse =
  | { type: 'progress'; id: number; fraction: number }
  | { type: 'loaded'; id: number; backend: Backend; cached: boolean }
  | { type: 'result'; id: number; pixels: ArrayBuffer; width: number; height: number }
  | { type: 'error'; id: number; message: string }
