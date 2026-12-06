import type { ModelSpec } from './models'

/** Size the image must be scaled to before it is given to the model. */
export function inputSize(
  input: ModelSpec['input'],
  width: number,
  height: number,
): { width: number; height: number } {
  if (input.mode === 'fixed') {
    return { width: input.width, height: input.height }
  }

  let scale = input.edge / Math.min(width, height)

  if (Math.max(width, height) * scale > input.maxEdge) {
    scale = input.maxEdge / Math.max(width, height)
  }

  const snap = (value: number): number =>
    Math.max(input.divisor, Math.round((value * scale) / input.divisor) * input.divisor)

  return { width: snap(width), height: snap(height) }
}

/** Converts RGBA bytes to normalised planar RGB floats (the layout models expect). */
export function toTensorData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mean: readonly [number, number, number],
  std: readonly [number, number, number],
): Float32Array {
  const plane = width * height
  const data = new Float32Array(plane * 3)

  for (let i = 0; i < plane; i++) {
    data[i] = (rgba[i * 4]! / 255 - mean[0]) / std[0]
    data[plane + i] = (rgba[i * 4 + 1]! / 255 - mean[1]) / std[1]
    data[plane * 2 + i] = (rgba[i * 4 + 2]! / 255 - mean[2]) / std[2]
  }

  return data
}

/** Turns raw model output into 0–255 opacity values. */
export function maskFromOutput(output: ArrayLike<number>, activation: ModelSpec['activation']): Uint8Array {
  const mask = new Uint8Array(output.length)

  for (let i = 0; i < output.length; i++) {
    const value = activation === 'sigmoid' ? 1 / (1 + Math.exp(-output[i]!)) : output[i]!
    mask[i] = Math.round(Math.min(1, Math.max(0, value)) * 255)
  }

  return mask
}

/** Decodes IEEE half-precision values, for models that return float16 output. */
export function decodeFloat16(values: Uint16Array): Float32Array {
  const result = new Float32Array(values.length)

  for (let i = 0; i < values.length; i++) {
    const bits = values[i]!
    const sign = bits & 0x8000 ? -1 : 1
    const exponent = (bits >> 10) & 0x1f
    const fraction = bits & 0x3ff

    if (exponent === 0) {
      result[i] = sign * 2 ** -14 * (fraction / 1024)
    } else if (exponent === 31) {
      result[i] = fraction ? NaN : sign * Infinity
    } else {
      result[i] = sign * 2 ** (exponent - 15) * (1 + fraction / 1024)
    }
  }

  return result
}
