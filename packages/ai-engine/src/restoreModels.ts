import type { ModelFile } from './models'

/** A model that takes a picture and returns an improved picture of the same size. */
export interface RestoreModelSpec {
  id: string
  label: string
  licence: string
  /** Hugging Face repository the files come from. */
  repository: string
  file: ModelFile
  /** Weights stored in a second file that the model file refers to by name. */
  externalData?: ModelFile & { name: string }
  /**
   * The picture is processed in square tiles of this many pixels, so memory use stays
   * flat whatever the picture size. Must suit the model (SCUNet needs a multiple of 8).
   */
  tile: number
  /** Pixels on each side of a tile that are computed but thrown away, to hide tile seams. */
  overlap: number
  /** Channel order to keep on the graphics card. Set when the default order gives errors or wrong output. */
  gpuLayout?: 'NCHW' | 'NHWC'
  /** False when the model gives wrong results on the graphics card and must run on the processor. */
  gpu?: boolean
  /** For models that return a picture this many times larger; the result is shrunk back to size. */
  scale?: number
}

/**
 * Candidates looked up on 2026-12-07. Both take RGB values from 0 to 1 and return the
 * same, at any size. Licences are as stated in each repository and still need the
 * project owner's confirmation before a commercial release.
 */
export const restoreModels: RestoreModelSpec[] = [
  {
    id: 'denoise',
    label: 'SCUNet (real-photo denoising)',
    licence: 'Apache-2.0',
    repository: 'Heliosoph/scunet-onnx',
    file: {
      path: 'scunet_color_real_psnr.onnx',
      bytes: 3798678,
      sha256: '231be201ab413dbc999d7951caa9844846b93a12a40a41e037d6b5888ed4e88c',
    },
    externalData: {
      name: 'scunet_color_real_psnr.onnx.data',
      path: 'scunet_color_real_psnr.onnx.data',
      bytes: 73138176,
      sha256: '98825ea1210b641c71e5f052f582c70c49fd44b35387ebe2c034268c17df3feb',
    },
    tile: 256,
    overlap: 16,
  },
  {
    id: 'sharpen',
    label: 'Real-ESRGAN general x4v3 (detail recovery)',
    licence: 'BSD-3-Clause',
    repository: 'Heliosoph/realesrgan-onnx',
    file: {
      path: 'realesr-general-x4v3.onnx',
      bytes: 4871181,
      sha256: '09b757accd747d7e423c1d352b3e8f23e77cc5742d04bae958d4eb8082b76fa4',
    },
    // The model enlarges four times; shrinking that back gives a sharper picture at the original size.
    scale: 4,
    tile: 256,
    overlap: 16,
    gpuLayout: 'NCHW',
  },
  {
    id: 'sharpen-nafnet',
    label: 'NAFNet (deblurring)',
    licence: 'MIT',
    repository: 'opencv/deblurring_nafnet',
    file: {
      path: 'deblurring_nafnet_2025may.onnx',
      bytes: 91736251,
      sha256: '07263f416febecce10193dd648e950b22e397cf521eedab1a114ef77b2bc9587',
    },
    // This export averages over fixed 384-pixel windows, so smaller tiles fail outright.
    tile: 512,
    overlap: 16,
    // Kept for comparison only (open it with ?model=sharpen-nafnet). On the graphics card it returned
    // coloured noise in testing whatever the settings, and on the processor it is too slow to offer.
    gpu: false,
  },
]

export function getRestoreModel(id: string): RestoreModelSpec {
  const model = restoreModels.find((candidate) => candidate.id === id)

  if (!model) {
    throw new Error(`Unknown model "${id}"`)
  }

  return model
}

export function restoreFileUrl(baseUrl: string, model: RestoreModelSpec, path: string): string {
  return `${baseUrl.replace(/\/$/, '')}/${model.repository}/resolve/main/${path}`
}

/** Bytes downloaded the first time a model is used. */
export function restoreDownloadBytes(model: RestoreModelSpec): number {
  return model.file.bytes + (model.externalData?.bytes ?? 0)
}
