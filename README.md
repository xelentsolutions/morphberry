# Morphberry

Morphberry is a set of image, PDF and file-privacy tools that run on your own computer. You open it in a browser (or as a desktop app), drop in a file, and the work is done on your device. Your files are not uploaded.

It is an internal tool of Xelent Solutions that is also open for anyone to use, free of charge and without an account. It is provided as it is, with no warranty: please read the [Terms of Use](TERMS.md), the [Disclaimer](DISCLAIMER.md) and the [Privacy Policy](PRIVACY.md) before relying on it.

## Tools

**Image**

- **Image editor**: a layered editor with document tabs. Tools: select, hand, zoom, crop (with straighten, rotate, flip and aspect-ratio presets), marquee and lasso selections, eye dropper, brush, pencil, eraser, background eraser, gradient, burn and dodge, clone stamp, spot healing, red eye, text and shapes. Filters: eleven blurs, unsharp mask, skin smoothing and Super Zoom. Undo and redo throughout. Opens Photoshop (PSD) files with their layers: plain layers stay separate, groups and clipped layers are merged into one layer each, and adjustment layers are left out. PSD files cannot be saved back; results are saved as PNG, JPEG or WebP.
- **Resize image**: change pixel dimensions and export as JPEG, PNG or WebP.
- **Crop image**: crop with straighten, rotate, flip and aspect-ratio presets.
- **Blur image**: blur a whole photo or one area.
- **Enhance colours**: brightness, contrast and saturation.
- **Compress image**: MozJPEG, WebP, lossless PNG, and PNG with colour reduction.

**PDF**

- **Split PDF**: one file per page.
- **Combine into PDF**: join PDFs and images in any order.
- **PDF to images**: export pages as JPEG or PNG.

**AI** (models run on your device; see below)

- **Remove background**: remove, blur or replace the background, with a brush to correct the result.
- **AI Denoise**: reduce grain and noise.
- **AI Sharpen**: recover detail from slightly soft photos.

**Privacy**

- **Clean metadata**: remove hidden details before sharing a file, without re-encoding it. Photos (JPEG, PNG, WebP, GIF, HEIC, AVIF): location, camera details, editing history, captions, comments, thumbnails and anything appended after the picture; orientation, colour profile and print resolution can be kept. Videos (MP4, MOV): tags, location and dates. PDFs: title, author, software, dates and the hidden XML description. Word, Excel and PowerPoint (.docx, .xlsx, .pptx): document properties, names on comments and tracked changes, and hidden details in embedded pictures. Older Office files (.doc, .xls, .ppt): document properties and the preview picture; names stored inside tracked changes and comments stay. Not covered yet: TIFF photos, MKV and WebM videos, and telemetry tracks some cameras record alongside video (for example GoPro GPS).

## AI models

The AI tools use open models that run in your browser. Nothing is sent to a server for processing. Each model is **downloaded once**, the first time you use the tool that needs it, checked against a known checksum, and then kept in your browser's storage so that later use works offline.

| Used by | Model | Download size | Licence (as stated by its repository) | Source |
|---|---|---|---|---|
| Remove background, "Standard" | ORMBG | about 84 MB with a graphics card, about 42 MB without | Apache-2.0 | `onnx-community/ormbg-ONNX` |
| Remove background, "Portrait" | MODNet | about 25 MB | Apache-2.0 | `Xenova/modnet` |
| AI Denoise; Super Zoom "Remove JPEG artifacts" | SCUNet (real-photo, PSNR variant) | about 73 MB | Apache-2.0 | `Heliosoph/scunet-onnx` |
| AI Sharpen; Super Zoom "Enhance image details" | Real-ESRGAN general x4v3 | about 5 MB | BSD-3-Clause | `Heliosoph/realesrgan-onnx` |

Notes:

- The models are run with ONNX Runtime Web, which is bundled with the app (its WebAssembly file is about 29 MB and loads when an AI tool is first opened).
- A graphics card that supports WebGPU makes the AI tools far faster. Without one they still work, on the processor, but AI Denoise, AI Sharpen and Super Zoom become very slow on large images.
- A fifth model, NAFNet (`opencv/deblurring_nafnet`, MIT, about 88 MB), is in the code for comparison only. It is not offered in the interface and is downloaded only if someone opens `/ai-sharpen?model=sharpen-nafnet`.
- The licences above are what each model's repository states. They have not been independently verified against the original authors' terms. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Everything else (editing, filters, compression, PDF work, skin smoothing) is ordinary code with no model and no download.

## Fonts

The interface uses two bundled open-source typefaces. The text tool offers a few fonts that every computer has. Under **Settings** you can also turn on:

- **Google Fonts**: off by default. When on, a font is downloaded from Google the first time you pick it.
- **Fonts installed on this computer**: asks your browser for permission. Chrome and Edge only.
- **Your own fonts**: upload font files, which are stored in your browser on this device.

## Privacy in short

- Your files are processed on your device and are never uploaded.
- There are no accounts, no analytics, no advertising and no tracking cookies.
- The only network requests are for the app itself, for AI model files the first time they are needed, and for Google Fonts if you switch that on.

The full detail is in the [Privacy Policy](PRIVACY.md).

## Running it yourself

Requirements: Node.js 22 or 24, and [pnpm](https://pnpm.io). The desktop app also needs Rust and the platform build tools that [Tauri 2](https://tauri.app) lists.

```sh
pnpm install
pnpm dev          # the web app, at http://localhost:5183
pnpm test         # unit tests
pnpm typecheck    # type checks for every package
pnpm dev:desktop  # the desktop window (start `pnpm dev` first)
```

### Where the AI models come from

The models are downloaded from their repositories on [Hugging Face](https://huggingface.co) the first time they are needed. This works out of the box after a clone, in a built website and in the desktop app. In development the dev server fetches them on the page's behalf under `/models`; a built app downloads them from Hugging Face directly, and its content security policy allows `huggingface.co` and `*.hf.co` for that reason.

To serve the models from your own host instead, set `VITE_MODEL_BASE_URL` to its address when building. The host must use the same paths as the repositories listed above, for example `<base>/Xenova/modnet/resolve/main/onnx/model.onnx`, and must allow cross-origin requests. The web build adds that address to the content security policy for you; for the desktop app, add it to `connect-src` in `apps/desktop/src-tauri/tauri.conf.json` as well.

## Desktop installers

The desktop app is a [Tauri 2](https://tauri.app) shell around the same web app. To build an installer for the system you are on:

```sh
pnpm --filter @morphberry/desktop tauri build
```

Installers for Windows and macOS (Apple silicon and Intel) are also built on GitHub by the workflow in `.github/workflows/release.yml`. To publish a version: set the new version number in `apps/desktop/src-tauri/tauri.conf.json`, commit and push, then start the workflow from the Actions tab (Release desktop installers, Run workflow). It builds the installers and attaches them to a draft release named after that version. Review the draft and publish it; publishing creates the version tag.

The installers are **not code-signed**. Windows will warn about an unknown publisher, and macOS will refuse to open the app until the user allows it in System Settings. Removing those warnings needs a Windows code-signing certificate and an Apple Developer account.

## Project layout

This is a pnpm workspace.

| Path | What it holds |
|---|---|
| `apps/web` | The Vue application: shell, pages, theme |
| `apps/desktop` | The Tauri 2 desktop shell around the same application |
| `packages/core` | Tool registry, cancellable jobs, limits, file naming |
| `packages/platform` | Opening and saving files in a browser or on the desktop |
| `packages/image-engine` | Resizing, filters, colour and pixel maths |
| `packages/compression-engine` | Image compression in a worker |
| `packages/pdf-engine` | PDF splitting, combining and rendering |
| `packages/ai-engine` | Model download, caching, checksums and inference |
| `packages/editor` | The layered image editor engine |
| `packages/metadata-engine` | Removes hidden details from photos, videos, PDFs and Office files |
| `packages/ui` | Tool screens and shared components |

## Current state and known limits

- Developed and checked on Windows in a Chromium browser. The Windows installer has been built, installed and tried: every tool opens, and compression, PDF rendering, metadata cleaning, the image editor, Remove background and AI Sharpen all ran in the installed app. Its open and save dialogs were not exercised in that check. The release workflow on GitHub has built the Windows and macOS installers. The macOS installers have **not** yet been opened on a Mac, and the app has not been tested in Safari or Firefox.
- Very large images can be slow or run out of memory; limits are 200 MB per file (1 GB for videos in Clean metadata) and 100 megapixels.
- Clean metadata is covered by automated tests on small constructed files and one real JPEG. It has not yet been checked against real phone videos, HEIC or AVIF photos, or files saved by Acrobat and Microsoft Office. Open the cleaned copy and check it before you share it, and keep your original.
- Opening PSD files has been checked with generated test files, not with files saved by Photoshop.
- Password-protected PDFs are not supported.
- The AI results are produced by statistical models and can be wrong. Check them before you rely on them.

## Legal

- [Terms of Use](TERMS.md)
- [Privacy Policy](PRIVACY.md)
- [Disclaimer](DISCLAIMER.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Security](SECURITY.md)

## Licence and contributing

The source code is released under the [MIT License](LICENSE): you are free to use it, change it and build on it. Improvements are welcome as pull requests.

The MIT License covers Morphberry's own code. The AI models, fonts and libraries it uses keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
