// Crewdeck — live view of every Claude Code agent across your workspaces.
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  devtools: { enabled: false },
  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],
  ui: {
    fonts: false
  },
  icon: {
    provider: 'server',
    fallbackToApi: false,
    serverBundle: { collections: ['lucide'] },
    // Icons chosen at runtime (status, agent type) are listed so they work offline.
    clientBundle: { scan: true, sizeLimitKb: 512, icons: ["lucide:download", "lucide:file", "lucide:file-text", "lucide:image", "lucide:music", "lucide:paperclip", "lucide:video", "lucide:activity", "lucide:arrow-left", "lucide:ban", "lucide:bell", "lucide:bell-off", "lucide:bell-ring", "lucide:book-open", "lucide:bot", "lucide:braces", "lucide:calendar-clock", "lucide:chart-column", "lucide:check", "lucide:check-check", "lucide:chevron-down", "lucide:chevron-left", "lucide:chevron-right", "lucide:chevron-up", "lucide:circle", "lucide:circle-alert", "lucide:circle-check", "lucide:circle-dot", "lucide:circle-help", "lucide:circle-stop", "lucide:circle-x", "lucide:clipboard-check", "lucide:clock", "lucide:clock-3", "lucide:clock-alert", "lucide:coins", "lucide:copy", "lucide:cpu", "lucide:dot", "lucide:ellipsis", "lucide:external-link", "lucide:file-code-2", "lucide:file-diff", "lucide:file-pen", "lucide:file-plus", "lucide:filter-x", "lucide:flask-conical", "lucide:fold-vertical", "lucide:folder", "lucide:folder-git-2", "lucide:folder-kanban", "lucide:folder-open", "lucide:folder-tree", "lucide:gauge", "lucide:git-branch", "lucide:git-branch-plus", "lucide:git-merge", "lucide:hand", "lucide:history", "lucide:hourglass", "lucide:info", "lucide:layout-dashboard", "lucide:layout-grid", "lucide:list-checks", "lucide:list-filter", "lucide:list-plus", "lucide:list-tree", "lucide:loader", "lucide:map", "lucide:maximize-2", "lucide:message-circle-question", "lucide:message-circle-reply", "lucide:message-square-text", "lucide:minimize-2", "lucide:monitor", "lucide:moon", "lucide:orbit", "lucide:panel-left-close", "lucide:panel-left-open", "lucide:panel-right-close", "lucide:panel-right-open", "lucide:pencil", "lucide:play", "lucide:power", "lucide:radar", "lucide:radio", "lucide:refresh-cw", "lucide:reply", "lucide:rotate-cw", "lucide:save", "lucide:scan-eye", "lucide:search", "lucide:search-x", "lucide:send", "lucide:settings-2", "lucide:shield", "lucide:shield-check", "lucide:sparkles", "lucide:square", "lucide:square-terminal", "lucide:sun", "lucide:sun-dim", "lucide:table", "lucide:telescope", "lucide:terminal", "lucide:triangle-alert", "lucide:workflow", "lucide:wrench", "lucide:x", "lucide:layout-template", "lucide:pen-tool", "lucide:film", "lucide:file-spreadsheet", "lucide:file-x", "lucide:images", "lucide:app-window", "lucide:folder-search", "lucide:message-square", "lucide:user", "lucide:square-function", "lucide:box", "lucide:type", "lucide:heading", "lucide:keyboard", "lucide:eye", "lucide:code", "lucide:loader-circle", "lucide:circle-off", "lucide:smartphone", "lucide:chrome", "lucide:pin", "lucide:pin-off"] }
  },
  app: {
    head: {
      title: 'Crewdeck',
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]
    }
  },
  // No other website may show Crewdeck in a frame. 'self', not 'none': the app frames its own previews. Not in
  // development; the page itself gets a fuller policy (server/plugins/pageCsp.ts).
  $production: { routeRules: { '/**': { headers: { 'content-security-policy': "frame-ancestors 'self'" } } } },
  nitro: {
    // better-sqlite3 is a native module: keep it external so its binary is copied as-is.
    externals: { external: ['better-sqlite3'] },
    // "Rebuild and restart" builds beside the running app (it locks .output), into OBSERVER_BUILD_DIR; the launcher swaps it in.
    ...(process.env.OBSERVER_BUILD_DIR ? { output: { dir: process.env.OBSERVER_BUILD_DIR } } : {})
  }
})
