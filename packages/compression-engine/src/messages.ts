export type CompressFormat = 'image/jpeg' | 'image/png' | 'image/webp'

export interface CompressRequest {
  pixels: ArrayBuffer
  width: number
  height: number
  format: CompressFormat
  /** 0–1; ignored for PNG. */
  quality: number
  /**
   * PNG only. When set (2–256), the image is reduced to that many colours before it is
   * optimised: a lossy step that usually makes the file far smaller. Omit for lossless PNG.
   */
  pngColors?: number
}

export type CompressResponse = { ok: true; bytes: ArrayBuffer } | { ok: false; message: string }
