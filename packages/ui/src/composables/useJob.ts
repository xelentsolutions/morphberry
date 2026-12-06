import { JobCancelledError, startJob, type JobContext, type JobStatus } from '@morphberry/core'
import { ref } from 'vue'

/** Reactive wrapper around a cancellable job, for progress bars and error messages. */
export function useJob<T>() {
  const status = ref<JobStatus>('idle')
  const progress = ref(0)
  const error = ref<string | null>(null)
  let cancelCurrent: (() => void) | undefined

  async function run(task: (context: JobContext) => Promise<T>): Promise<T | undefined> {
    cancelCurrent?.()
    status.value = 'running'
    progress.value = 0
    error.value = null

    const job = startJob(task, (fraction) => (progress.value = fraction))
    cancelCurrent = job.cancel

    try {
      const value = await job.result
      status.value = 'done'

      return value
    } catch (caught) {
      if (caught instanceof JobCancelledError) {
        status.value = 'cancelled'
      } else {
        status.value = 'failed'
        error.value = caught instanceof Error ? caught.message : 'Something went wrong.'
      }

      return undefined
    }
  }

  function cancel(): void {
    cancelCurrent?.()
  }

  function reset(): void {
    cancel()
    status.value = 'idle'
    progress.value = 0
    error.value = null
  }

  return { status, progress, error, run, cancel, reset }
}
