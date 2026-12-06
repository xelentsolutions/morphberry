/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import { loadModelFile } from './download'
import type { WorkerRequest, WorkerResponse } from './messages'
import { modelUrl, type Backend, type ModelSpec } from './models'
import { decodeFloat16, maskFromOutput, toTensorData } from './tensor'

// Load the runtime from our own bundle, never from a CDN, and stay single-threaded
// so the page does not need cross-origin isolation headers.
ort.env.wasm.wasmPaths = { wasm: wasmUrl }
ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

let session: ort.InferenceSession | null = null
let model: ModelSpec | null = null

function post(message: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer)
}

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu

    return !!gpu && (await gpu.requestAdapter()) !== null
  } catch {
    return false
  }
}

async function createSession(
  spec: ModelSpec,
  baseUrl: string,
  backend: Backend,
  onProgress: (fraction: number) => void,
): Promise<{ session: ort.InferenceSession; cached: boolean }> {
  const { buffer, cached } = await loadModelFile(modelUrl(baseUrl, spec, backend), spec.files[backend], onProgress)

  return {
    session: await ort.InferenceSession.create(new Uint8Array(buffer), { executionProviders: [backend] }),
    cached,
  }
}

async function load(request: Extract<WorkerRequest, { type: 'load' }>): Promise<void> {
  await session?.release()
  session = null

  const onProgress = (fraction: number): void => post({ type: 'progress', id: request.id, fraction })
  const useGpu =
    request.backend === 'webgpu' || (request.backend === 'auto' && request.model.gpu && (await hasWebGpu()))
  let backend: Backend = useGpu ? 'webgpu' : 'wasm'
  let created: Awaited<ReturnType<typeof createSession>>

  try {
    created = await createSession(request.model, request.baseUrl, backend, onProgress)
  } catch (error) {
    if (backend === 'wasm' || request.backend === 'webgpu') {
      throw error
    }

    // The GPU path can fail on unsupported drivers; the CPU path works everywhere.
    backend = 'wasm'
    created = await createSession(request.model, request.baseUrl, backend, onProgress)
  }

  session = created.session
  model = request.model
  post({ type: 'loaded', id: request.id, backend, cached: created.cached })
}

async function run(request: Extract<WorkerRequest, { type: 'run' }>): Promise<void> {
  if (!session || !model) {
    throw new Error('The model is not loaded.')
  }

  const data = toTensorData(new Uint8ClampedArray(request.pixels), request.width, request.height, model.mean, model.std)
  const input = new ort.Tensor('float32', data, [1, 3, request.height, request.width])
  const results = await session.run({ [session.inputNames[0]!]: input })
  const output = results[session.outputNames[0]!]!
  const raw = output.data instanceof Uint16Array ? decodeFloat16(output.data) : (output.data as ArrayLike<number>)
  const mask = maskFromOutput(raw, model.activation)
  const dims = output.dims

  post(
    {
      type: 'result',
      id: request.id,
      mask: mask.buffer as ArrayBuffer,
      width: dims[dims.length - 1]!,
      height: dims[dims.length - 2]!,
    },
    [mask.buffer],
  )
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  const task = request.type === 'load' ? load(request) : run(request)

  task.catch((error: unknown) => {
    post({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : 'Background removal failed.',
    })
  })
})
