<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'primary' | 'secondary' | 'ghost'; disabled?: boolean }>(), {
  variant: 'secondary',
  disabled: false,
})
</script>

<template>
  <button
    type="button"
    :disabled="disabled"
    class="inline-flex h-9 items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50"
    :class="{
      'bg-accent text-accent-ink hover:bg-accent-strong': variant === 'primary',
      'border border-line bg-panel text-ink hover:bg-raised': variant === 'secondary',
      'text-muted hover:bg-raised hover:text-ink': variant === 'ghost',
    }"
  >
    <slot />
  </button>
</template>
