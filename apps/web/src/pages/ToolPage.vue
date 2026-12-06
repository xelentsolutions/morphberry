<script setup lang="ts">
import { toolComponents, tools } from '@morphberry/ui'
import { computed, defineAsyncComponent } from 'vue'

const props = defineProps<{ toolId: string }>()

const tool = computed(() => tools.get(props.toolId))
const component = computed(() => {
  const loader = toolComponents[props.toolId]

  return loader ? defineAsyncComponent(loader) : null
})
</script>

<template>
  <component :is="component" v-if="tool && component" :key="tool.id" :tool="tool" />
</template>
