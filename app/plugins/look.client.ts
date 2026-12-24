// The user's own look. Language: read before the first page is drawn (utils/i18n.ts). Colours: there before the first page is drawn, and follow a change made in another window.
// Crew theme: read again when another window chose another one.
export default defineNuxtPlugin(async () => {
  const { load } = useColors()
  const crew = useCrewThemes()
  load()
  await loadLanguage()
  // The server words the desktop notifications: tell it a language chosen in this browser, once.
  const told = localStorage.getItem('observer:language-told') ?? 'en'
  if (told !== language()) $fetch('/api/settings', { method: 'PUT', body: { language: language() } }).then(() => localStorage.setItem('observer:language-told', language())).catch(() => {})
  window.addEventListener('storage', (e) => {
    if (e.key === 'observer:colors' || e.key === null) load()
    if (e.key === 'observer:crew-theme') crew.load()
  })
})
