/// <reference lib="webworker" />
import { applyFilter, type FilterSpec } from './filters'

export interface FilterRequest {
  pixels: ArrayBuffer
  width: number
  height: number
  spec: FilterSpec
}

export type FilterResponse = { ok: true; pixels: ArrayBuffer } | { ok: false; message: string }

self.addEventListener('message', (event: MessageEvent<FilterRequest>) => {
  const { pixels, width, height, spec } = event.data

  try {
    const data = new Uint8ClampedArray(pixels)
    applyFilter({ data, width, height }, spec)
    const response: FilterResponse = { ok: true, pixels: data.buffer }
    self.postMessage(response, [data.buffer])
  } catch (error) {
    const response: FilterResponse = {
      ok: false,
      message: error instanceof Error ? error.message : 'The filter could not be applied.',
    }
    self.postMessage(response)
  }
})
