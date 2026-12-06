import { describe, expect, it } from 'vitest'
import { getModel, modelUrl, models } from './models'
import { decodeFloat16, inputSize, maskFromOutput, toTensorData } from './tensor'

describe('inputSize', () => {
  it('returns the fixed size for fixed-size models', () => {
    expect(inputSize({ mode: 'fixed', width: 1024, height: 1024 }, 4000, 3000)).toEqual({ width: 1024, height: 1024 })
  })

  it('scales the shortest edge and snaps to the divisor', () => {
    const input = { mode: 'shortest-edge', edge: 512, divisor: 32, maxEdge: 1280 } as const
    expect(inputSize(input, 4000, 3000)).toEqual({ width: 672, height: 512 })
    expect(inputSize(input, 600, 900)).toEqual({ width: 512, height: 768 })
  })

  it('caps very wide images', () => {
    const input = { mode: 'shortest-edge', edge: 512, divisor: 32, maxEdge: 1280 } as const
    expect(inputSize(input, 8000, 1000)).toEqual({ width: 1280, height: 160 })
  })
})

describe('toTensorData', () => {
  it('writes normalised planar RGB', () => {
    const rgba = new Uint8ClampedArray([255, 0, 127.5, 255, 0, 255, 255, 0])
    const data = toTensorData(rgba, 2, 1, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5])

    expect([...data].map((value) => Math.round(value * 100) / 100)).toEqual([1, -1, -1, 1, 0, 1])
  })
})

describe('maskFromOutput', () => {
  it('clamps plain output to 0–255', () => {
    expect([...maskFromOutput([-0.2, 0, 0.5, 1, 1.4], 'none')]).toEqual([0, 0, 128, 255, 255])
  })

  it('applies a sigmoid when the model needs one', () => {
    expect([...maskFromOutput([-20, 0, 20], 'sigmoid')]).toEqual([0, 128, 255])
  })
})

describe('decodeFloat16', () => {
  it('decodes common half-precision values', () => {
    expect([...decodeFloat16(new Uint16Array([0x0000, 0x3c00, 0xbc00, 0x3800, 0x4000]))]).toEqual([0, 1, -1, 0.5, 2])
  })
})

describe('models', () => {
  it('builds download URLs and has complete checksums', () => {
    expect(modelUrl('/models/', getModel('modnet'), 'wasm')).toBe('/models/Xenova/modnet/resolve/main/onnx/model.onnx')

    for (const model of models) {
      expect(model.files.webgpu.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(model.files.wasm.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })
})
