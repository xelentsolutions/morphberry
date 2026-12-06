import {
  Crop,
  Droplet,
  Eraser,
  EyeOff,
  FileStack,
  Focus,
  Files,
  Images,
  Minimize2,
  PenTool,
  Scaling,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-vue-next'
import type { Component } from 'vue'

export const toolIcons: Record<string, Component> = {
  'image-editor': PenTool,
  'resize-image': Scaling,
  'crop-image': Crop,
  'blur-image': Droplet,
  'enhance-colors': SlidersHorizontal,
  'compress-image': Minimize2,
  'split-pdf': FileStack,
  'merge-pdf': Files,
  'pdf-to-jpg': Images,
  'remove-background': Eraser,
  'ai-denoise': Sparkles,
  'ai-sharpen': Focus,
  'clean-metadata': EyeOff,
}
