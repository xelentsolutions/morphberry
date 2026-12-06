import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * The page only allows downloads from addresses named in its security policy. When a build
 * names its own model host, that address is added to the policy here.
 */
function allowModelHost(host: string | undefined): Plugin {
  return {
    name: 'morphberry-allow-model-host',
    transformIndexHtml(html) {
      if (!host || !/^https?:\/\//.test(host)) {
        return html
      }

      return html.replace("connect-src 'self'", `connect-src 'self' ${new URL(host).origin}`)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [vue(), tailwindcss(), allowModelHost(loadEnv(mode, process.cwd(), 'VITE_').VITE_MODEL_BASE_URL)],
  // Tauri expects a fixed port and its own console output left intact.
  clearScreen: false,
  server: {
    port: 5183,
    strictPort: true,
    // Development only: AI models are fetched from Hugging Face through this server.
    // A built app downloads them from Hugging Face directly (see src/main.ts).
    proxy: {
      '/models': {
        target: 'https://huggingface.co',
        changeOrigin: true,
        followRedirects: true,
        rewrite: (path) => path.replace(/^\/models/, ''),
      },
    },
  },
  build: { target: 'es2022' },
  worker: { format: 'es' },
  // These packages load their own .wasm files, which pre-bundling would break.
  optimizeDeps: { exclude: ['@jsquash/jpeg', '@jsquash/webp', '@jsquash/oxipng', 'onnxruntime-web'] },
}))
