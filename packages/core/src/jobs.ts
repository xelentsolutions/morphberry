export type JobStatus = 'idle' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobContext {
  signal: AbortSignal
  /** Report progress as a fraction between 0 and 1. */
  progress: (fraction: number) => void
}

export interface JobHandle<T> {
  result: Promise<T>
  cancel: () => void
}

export class JobCancelledError extends Error {
  constructor() {
    super('Job was cancelled')
    this.name = 'JobCancelledError'
  }
}

export function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new JobCancelledError()
  }
}

/** Runs a cancellable job and reports clamped progress. */
export function startJob<T>(
  task: (context: JobContext) => Promise<T>,
  onProgress: (fraction: number) => void = () => {},
): JobHandle<T> {
  const controller = new AbortController()

  const progress = (fraction: number): void => {
    if (!controller.signal.aborted) {
      onProgress(Math.min(1, Math.max(0, fraction)))
    }
  }

  const result = (async () => {
    const value = await task({ signal: controller.signal, progress })
    throwIfCancelled(controller.signal)
    progress(1)

    return value
  })()

  return { result, cancel: () => controller.abort() }
}
