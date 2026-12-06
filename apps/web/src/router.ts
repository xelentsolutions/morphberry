import { tools } from '@morphberry/ui'
import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { isDesktop } from '@morphberry/platform'

export const router = createRouter({
  // The desktop shell serves files from a custom protocol with no server-side fallback.
  history: isDesktop() ? createWebHashHistory() : createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./pages/HomePage.vue') },
    { path: '/settings', name: 'settings', component: () => import('./pages/SettingsPage.vue') },
    {
      path: '/:toolId',
      name: 'tool',
      component: () => import('./pages/ToolPage.vue'),
      props: true,
      beforeEnter: (to) => (tools.get(String(to.params.toolId)) ? true : { name: 'home' }),
    },
  ],
})

router.afterEach((to) => {
  const tool = tools.get(String(to.params.toolId ?? ''))
  document.title = tool ? `${tool.title} – Morphberry` : to.name === 'settings' ? 'Settings – Morphberry' : 'Morphberry'
})
