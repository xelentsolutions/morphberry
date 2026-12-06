export interface CropPreset {
  key: string
  label: string
  /** Width divided by height. Null means any shape; "original" means the picture's own shape. */
  ratio: number | null | 'original'
}

/** Aspect ratios offered when cropping, with common social-media formats at the end. */
export const cropPresets: CropPreset[] = [
  { key: 'free', label: 'Freeform', ratio: null },
  { key: 'original', label: 'Original', ratio: 'original' },
  { key: '1:1', label: 'Square', ratio: 1 },
  { key: '9:16', label: '9 : 16', ratio: 9 / 16 },
  { key: '16:9', label: '16 : 9', ratio: 16 / 9 },
  { key: '4:5', label: '4 : 5', ratio: 4 / 5 },
  { key: '5:4', label: '5 : 4', ratio: 5 / 4 },
  { key: '3:4', label: '3 : 4', ratio: 3 / 4 },
  { key: '4:3', label: '4 : 3', ratio: 4 / 3 },
  { key: '2:3', label: '2 : 3', ratio: 2 / 3 },
  { key: '3:2', label: '3 : 2', ratio: 3 / 2 },
  { key: '5:7', label: '5 : 7', ratio: 5 / 7 },
  { key: '7:5', label: '7 : 5', ratio: 7 / 5 },
  { key: '1:2', label: '1 : 2', ratio: 1 / 2 },
  { key: '2:1', label: '2 : 1', ratio: 2 },
  { key: 'instagram-story', label: 'Instagram story', ratio: 9 / 16 },
  { key: 'instagram-post', label: 'Instagram post', ratio: 4 / 5 },
  { key: 'facebook-post', label: 'Facebook post', ratio: 1200 / 630 },
  { key: 'x-cover', label: 'X cover', ratio: 3 },
  { key: 'youtube', label: 'YouTube', ratio: 16 / 9 },
  { key: 'linkedin-cover', label: 'LinkedIn cover', ratio: 4 },
  { key: 'linkedin-post', label: 'LinkedIn post', ratio: 1200 / 627 },
]

/** The width ÷ height to lock the crop to, or null when it is free. */
export function ratioFor(key: string, originalAspect: number): number | null {
  const ratio = cropPresets.find((preset) => preset.key === key)?.ratio ?? null

  return ratio === 'original' ? originalAspect : ratio
}
