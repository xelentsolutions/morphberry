<script setup lang="ts">
defineProps<{ value: number; label: string }>()
</script>

<template>
  <div
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(value * 100)"
    class="h-1.5 w-full overflow-hidden rounded-full bg-line"
  >
    <div class="h-full rounded-full bg-accent transition-[width] duration-150" :style="{ width: `${value * 100}%` }" />
  </div>
</template>
