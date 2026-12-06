/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import { loadModelFile } from './download'
import type { Backend } from './models'
import type { RestoreRequest, RestoreResponse } from './restoreMessages'
import { restoreDownloadBytes, restoreFileUrl, type RestoreModelSpec } from './restoreModels'
import { decodeFloat16 } from './tensor'
import { enlargeAlpha, planTiles, readTile, writeTile } from './tiles'

// Load the runtime from our own bundle, never from a CDN, and stay single-threaded
// so the page does not need cross-origin isolation headers.
ort.env.wasm.wasmPaths = { wasm: wasmUrl }
ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

let session: ort.InferenceSession | null = null
let model: RestoreModelSpec | null = null

function post(message: RestoreResponse, transfer: Transferable[] = []): void {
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

async function load(request: Extract<RestoreRequest, { type: 'load' }>): Promise<void> {
  await session?.release()
  session = null

  const spec = request.model
  const total = restoreDownloadBytes(spec)
  const progress = (done: number): void => post({ type: 'progress', id: request.id, fraction: done / total })

  // The model and its weights are fetched (or read from the cache) once, then tried on each backend.
  const main = await loadModelFile(restoreFileUrl(request.baseUrl, spec, spec.file.path), spec.file, (fraction) =>
    progress(fraction * spec.file.bytes),
  )
  const extra = spec.externalData
    ? await loadModelFile(restoreFileUrl(request.baseUrl, spec, spec.externalData.path), spec.externalData, (fraction) =>
        progress(spec.file.bytes + fraction * spec.externalData!.bytes),
      )
    : null

  const create = (backend: Backend): Promise<ort.InferenceSession> =>
    ort.InferenceSession.create(new Uint8Array(main.buffer), {
      // Some models only work on the graphics card when it keeps the model's own channel order.
      executionProviders: [backend === 'webgpu' && spec.gpuLayout ? { name: 'webgpu', preferredLayout: spec.gpuLayout } : backend],
      enableMemPattern: backend === 'webgpu' && spec.gpuLayout ? false : undefined,
      externalData: extra && spec.externalData ? [{ path: spec.externalData.name, data: new Uint8Array(extra.buffer) }] : undefined,
    })

  const useGpu =
    request.backend === 'webgpu' || (request.backend === 'auto' && spec.gpu !== false && (await hasWebGpu()))
  let backend: Backend = useGpu ? 'webgpu' : 'wasm'

  try {
    session = await create(backend)
  } catch (error) {
    if (backend === 'wasm' || request.backend === 'webgpu') {
      throw error
    }

    // The GPU path can fail on unsupported drivers or operations; the CPU path works everywhere.
    backend = 'wasm'
    session = await create(backend)
  }

  model = spec
  post({ type: 'loaded', id: request.id, backend, cached: main.cached && (extra?.cached ?? true) })
}

async function run(request: Extract<RestoreRequest, { type: 'run' }>): Promise<void> {
  if (!session || !model) {
    throw new Error('The model is not loaded.')
  }

  const { tile, overlap } = model
  const { width, height } = request
  const source = new Uint8ClampedArray(request.pixels)
  const scale = model.scale ?? 1
  const outScale = request.outScale ?? 1

  if (!Number.isInteger(scale / outScale)) {
    throw new Error(`This model cannot enlarge ${outScale} times.`)
  }

  const outWidth = width * outScale
  const outHeight = height * outScale
  let output: Uint8ClampedArray

  if (outScale === 1) {
    // Start from a copy so transparency carries over untouched.
    output = new Uint8ClampedArray(source)
  } else {
    output = new Uint8ClampedArray(outWidth * outHeight * 4)
    enlargeAlpha(source, width, height, output, outScale)
  }

  const input = new Float32Array(tile * tile * 3)
  const tiles = planTiles(width, height, tile, overlap)
  const inputName = session.inputNames[0]!
  const outputName = session.outputNames[0]!

  for (const [index, kept] of tiles.entries()) {
    readTile(source, width, height, kept, tile, overlap, input)
    const results = await session.run({ [inputName]: new ort.Tensor('float32', input, [1, 3, tile, tile]) })
    const tensor = results[outputName]!
    const data = tensor.data instanceof Uint16Array ? decodeFloat16(tensor.data) : (tensor.data as ArrayLike<number>)
    writeTile(output, outWidth, kept, tile, overlap, data, scale, outScale)
    tensor.dispose()
    post({ type: 'progress', id: request.id, fraction: (index + 1) / tiles.length })
  }

  post({ type: 'result', id: request.id, pixels: output.buffer as ArrayBuffer, width: outWidth, height: outHeight }, [output.buffer])
}

self.addEventListener('message', (event: MessageEvent<RestoreRequest>) => {
  const request = event.data
  const task = request.type === 'load' ? load(request) : run(request)

  task.catch((error: unknown) => {
    post({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : 'The image could not be processed.',
    })
  })
})
