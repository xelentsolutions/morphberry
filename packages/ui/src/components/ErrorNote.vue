<script setup lang="ts">
import { CircleAlert } from 'lucide-vue-next'

defineProps<{ message: string }>()
</script>

<template>
  <p role="alert" class="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
    <CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    {{ message }}
  </p>
</template>
