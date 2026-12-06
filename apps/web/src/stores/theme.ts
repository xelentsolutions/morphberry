import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useThemeStore = defineStore('theme', () => {
  const dark = ref(document.documentElement.classList.contains('dark'))

  function toggle(): void {
    dark.value = !dark.value
    document.documentElement.classList.toggle('dark', dark.value)
    localStorage.setItem('morphberry-theme', dark.value ? 'dark' : 'light')
  }

  return { dark, toggle }
})
