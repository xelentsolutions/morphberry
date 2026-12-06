import type { Backend, ModelSpec } from './models'

export type BackendPreference = Backend | 'auto'

export type WorkerRequest =
  | { type: 'load'; id: number; model: ModelSpec; baseUrl: string; backend: BackendPreference }
  | { type: 'run'; id: number; pixels: ArrayBuffer; width: number; height: number }

export type WorkerResponse =
  | { type: 'progress'; id: number; fraction: number }
  | { type: 'loaded'; id: number; backend: Backend; cached: boolean }
  | { type: 'result'; id: number; mask: ArrayBuffer; width: number; height: number }
  | { type: 'error'; id: number; message: string }
