<script setup lang="ts">
import type { ToolDefinition } from '@morphberry/core'
import { ShieldCheck } from 'lucide-vue-next'

/**
 * The frame every tool sits in: a slim title bar across the top and the tool below it.
 * Ordinary tools scroll inside the frame. With `wide`, the tool gets the whole area to lay
 * out for itself, which the image editor uses to keep its canvas as large as possible.
 */
withDefaults(defineProps<{ tool: ToolDefinition; wide?: boolean }>(), { wide: false })
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col">
    <header class="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-panel px-4">
      <h1 class="shrink-0 font-display text-[17px] font-semibold tracking-tight text-ink">{{ tool.title }}</h1>
      <p class="hidden min-w-0 flex-1 truncate text-[13px] text-muted lg:block">{{ tool.description }}</p>
      <p v-if="tool.local" class="ml-auto inline-flex shrink-0 items-center gap-1.5 text-xs text-muted">
        <ShieldCheck class="size-3.5 text-ok" aria-hidden="true" />
        <span class="hidden sm:inline">Runs on your device. Files are not uploaded.</span>
        <span class="sm:hidden">On your device</span>
      </p>
    </header>

    <div v-if="wide" class="flex min-h-0 flex-1 flex-col gap-2 p-2">
      <slot />
    </div>
    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 md:p-7">
        <slot />
      </div>
    </div>
  </section>
</template>
