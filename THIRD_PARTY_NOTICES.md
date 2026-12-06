# Third-party notices

Morphberry is built on the work of others. This file lists the third-party models, fonts and software it uses, with the licence each one states.

The licences below were read from each project's own package or repository on 7 December 2026. They are listed in good faith and have not been legally reviewed. If you redistribute Morphberry or use model output commercially, check the current licence of each item yourself.

## AI models

These are not shipped with Morphberry. Each is downloaded to the user's device the first time the relevant tool is used.

| Model | Used by | Stated licence | Repository (Hugging Face) | Original work |
|---|---|---|---|---|
| ORMBG | Remove background ("Standard") | Apache-2.0 | `onnx-community/ormbg-ONNX` | Open Remove Background Model (ORMBG) |
| MODNet | Remove background ("Portrait") | Apache-2.0 | `Xenova/modnet` | MODNet, by Ke et al. |
| SCUNet (real-photo, PSNR variant) | AI Denoise; Super Zoom "Remove JPEG artifacts" | Apache-2.0 (the repository also includes an MIT licence file) | `Heliosoph/scunet-onnx` | SCUNet, by Kai Zhang et al. |
| Real-ESRGAN general x4v3 | AI Sharpen; Super Zoom "Enhance image details" | BSD-3-Clause | `Heliosoph/realesrgan-onnx` | Real-ESRGAN, by Xintao Wang et al. |
| NAFNet (deblurring) | Not offered in the interface; kept for comparison | MIT | `opencv/deblurring_nafnet` | NAFNet, by Chen et al. (megvii-model) |

The SCUNet and Real-ESRGAN files come from a community conversion of the authors' published weights. Morphberry pins the checksum of every model file it downloads, so a file that changes will be rejected, but the conversions themselves have not been independently verified against the originals.

## Fonts bundled with the app

| Font | Licence |
|---|---|
| Hanken Grotesk (variable) | SIL Open Font License 1.1 |
| Bricolage Grotesque (variable) | SIL Open Font License 1.1 |

Fonts loaded through the optional Google Fonts setting are served by Google under each font's own licence.

## Software included in the app

| Package | Version | Licence |
|---|---|---|
| vue | 3.5.47 | MIT |
| vue-router | 5.6.1 | MIT |
| pinia | 4.1.0 | MIT |
| lucide-vue-next | 1.0.0 | ISC |
| ag-psd | 34.2.4 | MIT |
| fabric | 7.4.0 | MIT |
| fflate | 0.8.3 | MIT |
| pica | 10.0.3 | MIT |
| pdfjs-dist | 6.5.438 | Apache-2.0 |
| @cantoo/pdf-lib | 2.11.1 | MIT |
| @jsquash/jpeg (MozJPEG) | 1.6.0 | Apache-2.0 |
| @jsquash/webp | 1.5.0 | Apache-2.0 |
| @jsquash/oxipng | 2.3.0 | Apache-2.0 |
| upng-js | 2.1.0 | MIT |
| onnxruntime-web | 1.31.1 | MIT |
| @tauri-apps/plugin-dialog | 2.9.0 | MIT OR Apache-2.0 |
| @tauri-apps/plugin-fs | 2.8.0 | MIT OR Apache-2.0 |

These packages bring in further packages of their own, each under its own open-source licence. The full list, with exact versions, is in `pnpm-lock.yaml`.

## Software used to build the app

| Package | Version | Licence |
|---|---|---|
| vite | 8.4.1 | MIT |
| @vitejs/plugin-vue | 6.1.1 | MIT |
| tailwindcss, @tailwindcss/vite | 4.3.5 | MIT |
| typescript | 6.0.3 | Apache-2.0 |
| vue-tsc | 3.4.0 | MIT |
| vitest | 5.1.2 | MIT |
| @tauri-apps/cli, Tauri | 2.13.0 | Apache-2.0 OR MIT |
