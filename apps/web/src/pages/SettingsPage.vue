<script setup lang="ts">
import { formatBytes } from '@morphberry/core'
import { getPlatform } from '@morphberry/platform'
import {
  addCustomFont,
  BaseButton,
  basicFonts,
  enableAllFontSources,
  ErrorNote,
  fontFileExtensions,
  fontSettings,
  googleFonts,
  removeCustomFont,
  retrySystemFonts,
  setGoogleFontsEnabled,
  setSystemFontsEnabled,
} from '@morphberry/ui'
import { Trash2, Upload } from 'lucide-vue-next'
import { computed, ref } from 'vue'

const uploadError = ref<string | null>(null)
const uploading = ref(false)

const allEnabled = computed(
  () => fontSettings.google && (fontSettings.system || fontSettings.systemStatus === 'unsupported'),
)

async function upload(): Promise<void> {
  uploadError.value = null
  const platform = await getPlatform()
  const files = await platform.openFiles({ accept: fontFileExtensions.map((extension) => `.${extension}`), multiple: true })
  uploading.value = true

  for (const file of files) {
    try {
      await addCustomFont(file)
    } catch (error) {
      uploadError.value = error instanceof Error ? error.message : 'That font could not be added.'
    }
  }

  uploading.value = false
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
  <section class="mx-auto flex w-full max-w-3xl flex-col gap-8 p-5 md:p-9">
    <header>
      <h1 class="font-display text-[1.7rem] font-semibold tracking-tight text-ink">Settings</h1>
      <p class="mt-1 text-sm text-muted">These settings are saved on this device.</p>
    </header>

    <section aria-labelledby="fonts-heading" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="fonts-heading" class="text-base font-semibold text-ink">Fonts</h2>
          <p class="mt-0.5 text-sm text-muted">Choose which fonts the text tool in the image editor offers.</p>
        </div>
        <BaseButton :disabled="allEnabled" @click="enableAllFontSources">Turn on all font sources</BaseButton>
      </div>

      <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        <li class="flex items-start gap-4 p-4">
          <input type="checkbox" checked disabled class="mt-1 size-4 accent-accent" aria-labelledby="basic-fonts-label" />
          <div>
            <p id="basic-fonts-label" class="text-sm font-medium text-ink">Basic fonts</p>
            <p class="mt-0.5 text-sm text-muted">Always available: {{ basicFonts.join(', ') }}.</p>
          </div>
        </li>

        <li class="flex items-start gap-4 p-4">
          <input
            id="google-fonts"
            type="checkbox"
            class="mt-1 size-4 accent-accent"
            :checked="fontSettings.google"
            @change="setGoogleFontsEnabled(($event.target as HTMLInputElement).checked)"
          />
          <label for="google-fonts">
            <span class="text-sm font-medium text-ink">Google Fonts</span>
            <span class="mt-0.5 block text-sm text-muted">
              Adds {{ googleFonts.length }} popular fonts. A font is downloaded from Google the first time you pick it, so this
              needs an internet connection and Google sees the request. Your images stay on your device.
            </span>
          </label>
        </li>

        <li class="flex items-start gap-4 p-4">
          <input
            id="system-fonts"
            type="checkbox"
            class="mt-1 size-4 accent-accent"
            :checked="fontSettings.system"
            :disabled="fontSettings.systemStatus === 'unsupported'"
            @change="setSystemFontsEnabled(($event.target as HTMLInputElement).checked)"
          />
          <div>
            <label for="system-fonts" class="text-sm font-medium text-ink">Fonts installed on this computer</label>
            <p class="mt-0.5 text-sm text-muted">
              Lets you use every font installed on this computer. Your browser will ask for permission first.
            </p>
            <p class="mt-1.5 text-sm" role="status">
              <span v-if="fontSettings.systemStatus === 'unsupported'" class="text-muted">
                Not available in this browser. It works in Chrome and Edge on a computer.
              </span>
              <span v-else-if="fontSettings.systemStatus === 'loading'" class="text-muted">Reading installed fonts…</span>
              <span v-else-if="fontSettings.systemStatus === 'ready'" class="text-ink">
                {{ fontSettings.systemFamilies.length }} fonts found.
              </span>
              <template v-else-if="fontSettings.systemStatus === 'denied' || fontSettings.systemStatus === 'needs-permission'">
                <span class="text-danger">
                  {{
                    fontSettings.systemStatus === 'denied'
                      ? 'Permission was not given, so no installed fonts are listed.'
                      : 'Permission is needed again to list installed fonts.'
                  }}
                </span>
                <button type="button" class="ml-2 text-accent underline underline-offset-2" @click="retrySystemFonts">Ask again</button>
              </template>
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="custom-fonts-heading" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="custom-fonts-heading" class="text-base font-semibold text-ink">Your fonts</h2>
          <p class="mt-0.5 text-sm text-muted">
            Upload font files (.ttf, .otf, .woff, .woff2) to use them in the text tool. They are stored on this device only.
          </p>
        </div>
        <BaseButton variant="primary" :disabled="uploading" @click="upload">
          <Upload class="size-4" aria-hidden="true" />
          Upload fonts
        </BaseButton>
      </div>

      <ErrorNote v-if="uploadError" :message="uploadError" />

      <p v-if="fontSettings.custom.length === 0" class="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
        No fonts uploaded yet.
      </p>
      <ul v-else class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        <li v-for="font in fontSettings.custom" :key="font.id" class="flex items-center gap-4 px-4 py-3">
          <div class="min-w-0 flex-1">
            <p class="truncate text-xl text-ink" :style="{ fontFamily: `&quot;${font.family}&quot;` }">{{ font.family }}</p>
            <p class="truncate text-xs text-muted">{{ font.fileName }}, {{ formatBytes(font.size) }}</p>
          </div>
          <button type="button" class="icon-button" :aria-label="`Remove ${font.family}`" title="Remove" @click="removeCustomFont(font.id)">
            <Trash2 class="size-4" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </section>
  </section>
  </div>
</template>
