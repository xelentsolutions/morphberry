export interface ProcessingLimits {
  maxFileBytes: number
  maxDecodedPixels: number
  maxPdfPages: number
}

export const defaultLimits: ProcessingLimits = {
  maxFileBytes: 200 * 1024 * 1024,
  maxDecodedPixels: 100_000_000,
  maxPdfPages: 2000,
}

export class LimitExceededError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LimitExceededError'
  }
}

export function assertFileSize(bytes: number, limits: ProcessingLimits = defaultLimits): void {
  if (bytes > limits.maxFileBytes) {
    throw new LimitExceededError(
      `File is ${formatBytes(bytes)}; the limit is ${formatBytes(limits.maxFileBytes)}.`,
    )
  }
}

export function assertPixelCount(
  width: number,
  height: number,
  limits: ProcessingLimits = defaultLimits,
): void {
  if (width * height > limits.maxDecodedPixels) {
    throw new LimitExceededError(
      `Image is ${width}×${height}; the limit is ${limits.maxDecodedPixels.toLocaleString('en')} pixels.`,
    )
  }
}

export function assertPageCount(pages: number, limits: ProcessingLimits = defaultLimits): void {
  if (pages > limits.maxPdfPages) {
    throw new LimitExceededError(`PDF has ${pages} pages; the limit is ${limits.maxPdfPages}.`)
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}
