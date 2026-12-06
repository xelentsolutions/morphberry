<script setup lang="ts">
withDefaults(defineProps<{ label: string; value: number; min: number; max: number; unit?: string; step?: number }>(), {
  unit: '',
  step: 1,
})

// 'change' fires continuously while dragging; 'commit' fires once when the slider is released.
const emit = defineEmits<{ change: [value: number]; commit: [value: number] }>()
</script>

<template>
  <label class="flex flex-col gap-1 text-xs font-medium text-muted">
    <span class="flex justify-between">
      {{ label }}
      <span class="tabular-nums text-ink">{{ value }}{{ unit ? ` ${unit}` : '' }}</span>
    </span>
    <input
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :style="{ '--fill': `${((value - min) / (max - min)) * 100}%` }"
      :value="value"
      @input="emit('change', ($event.target as HTMLInputElement).valueAsNumber)"
      @change="emit('commit', ($event.target as HTMLInputElement).valueAsNumber)"
    />
  </label>
</template>
