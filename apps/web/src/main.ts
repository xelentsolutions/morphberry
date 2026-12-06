import { configureModelHost } from '@morphberry/ai-engine'
import { initFonts } from '@morphberry/ui'
import { configurePdfWorker } from '@morphberry/pdf-engine'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import './style.css'

configurePdfWorker(pdfWorkerUrl)

// Where AI models are downloaded from. In development that is /models, which the dev server
// forwards to Hugging Face. A built app goes to Hugging Face directly, unless another host
// with the same folder layout is named at build time.
const modelHost = import.meta.env.VITE_MODEL_BASE_URL || (import.meta.env.PROD ? 'https://huggingface.co' : '')

if (modelHost) {
  configureModelHost(modelHost)
}

void initFonts()

createApp(App).use(createPinia()).use(router).mount('#app')
