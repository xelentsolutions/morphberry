<script setup lang="ts">
import { tools } from '@morphberry/ui'
import { Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { categories } from './categories'
import { useThemeStore } from './stores/theme'
import { toolIcons } from './toolIcons'

const railKey = 'morphberry-rail'
const theme = useThemeStore()
const route = useRoute()

/** The person's own choice of a narrow or wide sidebar, once they have made one. */
const preference = ref<boolean | null>(
  localStorage.getItem(railKey) === null ? null : localStorage.getItem(railKey) === 'narrow',
)

// Until they choose, the sidebar steps aside in the image editor, which needs the room.
const narrow = computed(() => preference.value ?? route.params.toolId === 'image-editor')

function toggleRail(): void {
  preference.value = !narrow.value
  localStorage.setItem(railKey, preference.value ? 'narrow' : 'wide')
}

const linkClasses =
  'group relative flex h-8 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2 text-[13.5px] text-muted hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-accent'
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden md:flex-row">
    <aside
      class="flex shrink-0 flex-col border-b border-line bg-panel md:border-b-0 md:border-r"
      :class="narrow ? 'md:w-[3.25rem]' : 'md:w-56'"
    >
      <div class="flex h-12 shrink-0 items-center px-2.5" :class="narrow ? 'md:justify-center md:px-0' : ''">
        <RouterLink
          to="/"
          class="flex items-center gap-2.5 rounded-md font-display text-[17px] font-semibold tracking-tight text-ink focus-visible:outline-2 focus-visible:outline-accent"
          :title="narrow ? 'Morphberry home' : undefined"
        >
          <img src="/favicon.svg" alt="" class="size-7" />
          <span :class="narrow ? 'md:hidden' : ''">Morphberry</span>
        </RouterLink>

        <!-- On a phone the sidebar footer is hidden, so its two controls move up here. -->
        <div class="ml-auto flex items-center gap-0.5 md:hidden">
          <button
            type="button"
            class="icon-button"
            :aria-label="theme.dark ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="theme.toggle"
          >
            <component :is="theme.dark ? Sun : Moon" class="size-4" aria-hidden="true" />
          </button>
          <RouterLink :to="{ name: 'settings' }" class="icon-button" aria-label="Settings" active-class="!text-ink">
            <Settings class="size-4" aria-hidden="true" />
          </RouterLink>
        </div>
      </div>

      <nav
        aria-label="Tools"
        class="flex min-h-0 gap-3 overflow-x-auto px-2 pb-2 md:flex-1 md:flex-col md:gap-3 md:overflow-y-auto md:overflow-x-hidden"
      >
        <template v-for="group in categories" :key="group.category">
          <div v-if="tools.byCategory(group.category).length > 0" class="flex shrink-0 gap-0.5 md:flex-col">
            <!-- Wide: the category name. Narrow: just its colour, as a short rule. -->
            <p v-if="!narrow" class="hidden h-7 items-center gap-2 px-2 text-xs font-medium text-muted md:flex">
              <span class="size-1.5 rounded-full" :class="group.swatch" aria-hidden="true" />
              {{ group.label }}
            </p>
            <span v-else class="mx-auto mb-1 mt-1 hidden h-0.5 w-5 rounded-full md:block" :class="group.swatch" aria-hidden="true" />

            <RouterLink
              v-for="tool in tools.byCategory(group.category)"
              :key="tool.id"
              :to="{ name: 'tool', params: { toolId: tool.id } }"
              :class="[linkClasses, narrow ? 'md:justify-center md:px-0' : '']"
              :title="narrow ? tool.title : undefined"
              active-class="is-current bg-raised !text-ink font-medium"
            >
              <!-- The bar and the icon take the category colour only for the page you are on. -->
              <span class="absolute inset-y-1.5 left-0 hidden w-0.5 rounded-full group-[.is-current]:block" :class="group.swatch" aria-hidden="true" />
              <component :is="toolIcons[tool.id]" class="size-4 shrink-0" :class="group.currentText" aria-hidden="true" />
              <span :class="narrow ? 'md:sr-only' : ''">{{ tool.title }}</span>
            </RouterLink>
          </div>
        </template>
      </nav>

      <div class="hidden shrink-0 gap-0.5 border-t border-line p-2 md:flex" :class="narrow ? 'flex-col items-center' : 'items-center'">
        <RouterLink
          :to="{ name: 'settings' }"
          :class="[linkClasses, narrow ? 'w-8 justify-center px-0' : 'flex-1']"
          :title="narrow ? 'Settings' : undefined"
          active-class="bg-raised !text-ink font-medium"
        >
          <Settings class="size-4 shrink-0" aria-hidden="true" />
          <span :class="narrow ? 'sr-only' : ''">Settings</span>
        </RouterLink>
        <button
          type="button"
          class="icon-button"
          :aria-label="theme.dark ? 'Switch to light mode' : 'Switch to dark mode'"
          :title="theme.dark ? 'Light mode' : 'Dark mode'"
          @click="theme.toggle"
        >
          <component :is="theme.dark ? Sun : Moon" class="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="narrow ? 'Show tool names' : 'Hide tool names'"
          :title="narrow ? 'Show tool names' : 'Hide tool names'"
          :aria-expanded="!narrow"
          @click="toggleRail"
        >
          <component :is="narrow ? PanelLeftOpen : PanelLeftClose" class="size-4" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <!-- Each page fills the remaining space and looks after its own scrolling. -->
    <main class="flex min-h-0 min-w-0 flex-1 flex-col">
      <RouterView />
    </main>
  </div>
</template>
