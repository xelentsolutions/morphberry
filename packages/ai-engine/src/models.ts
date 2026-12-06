export type Backend = 'webgpu' | 'wasm'

export interface ModelFile {
  /** Path inside the model repository. */
  path: string
  bytes: number
  sha256: string
}

export interface ModelSpec {
  id: string
  label: string
  /** What the model is good at, shown next to the picker. */
  bestFor: string
  licence: string
  /** Hugging Face repository the files come from. */
  repository: string
  /** False when the model gives wrong results on the GPU and must run on the CPU. */
  gpu: boolean
  /** GPU uses half-precision weights; CPU needs full-precision or quantized ones. */
  files: Record<Backend, ModelFile>
  input:
    | { mode: 'fixed'; width: number; height: number }
    | { mode: 'shortest-edge'; edge: number; divisor: number; maxEdge: number }
  mean: [number, number, number]
  std: [number, number, number]
  /** Whether the raw output still needs a sigmoid to become a 0–1 mask. */
  activation: 'none' | 'sigmoid'
}

const modnetFile: ModelFile = {
  path: 'onnx/model.onnx',
  bytes: 25888640,
  sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
}

/**
 * Models chosen from a browser benchmark on 2026-12-06 (Windows, WebView2-class Chromium).
 * BiRefNet-lite (MIT) was also tried: its half-precision GPU build did not finish a
 * 1024×1024 image within two minutes, so it is left out until that is resolved.
 * The first entry is the default.
 */
export const models: ModelSpec[] = [
  {
    id: 'ormbg',
    label: 'Standard',
    bestFor: 'Best results. Made for people, and also handled animals well in testing.',
    licence: 'Apache-2.0',
    repository: 'onnx-community/ormbg-ONNX',
    gpu: true,
    files: {
      webgpu: {
        path: 'onnx/model_fp16.onnx',
        bytes: 88117930,
        sha256: '06e4236d2c2fae771f56b6e4723b6ed870a554b661ea4da4a74f650bbd53cf57',
      },
      wasm: {
        path: 'onnx/model_quantized.onnx',
        bytes: 44315205,
        sha256: 'ffbcae62a7b675d616e64cb392ee028786c4cf74f83596590fba13733ef00171',
      },
    },
    input: { mode: 'fixed', width: 1024, height: 1024 },
    mean: [0, 0, 0],
    std: [1, 1, 1],
    activation: 'none',
  },
  {
    id: 'modnet',
    label: 'Portrait (small and fast)',
    bestFor: 'Head-and-shoulders photos of people. Smallest download.',
    licence: 'Apache-2.0',
    repository: 'Xenova/modnet',
    // On the GPU this model left holes in the subject; the CPU result is clean and takes about 2 seconds.
    gpu: false,
    files: { webgpu: modnetFile, wasm: modnetFile },
    input: { mode: 'shortest-edge', edge: 512, divisor: 32, maxEdge: 1280 },
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
    activation: 'none',
  },
]

export function getModel(id: string): ModelSpec {
  const model = models.find((candidate) => candidate.id === id)

  if (!model) {
    throw new Error(`Unknown model "${id}"`)
  }

  return model
}

export function modelUrl(baseUrl: string, model: ModelSpec, backend: Backend): string {
  return `${baseUrl.replace(/\/$/, '')}/${model.repository}/resolve/main/${model.files[backend].path}`
}
