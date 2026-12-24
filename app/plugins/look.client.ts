// The user's own look. Colours: there before the first page is drawn, and follow a change made in another window.
// Crew theme: read again when another window chose another one.
export default defineNuxtPlugin(() => {
  const { load } = useColors()
  const crew = useCrewThemes()
  load()
  window.addEventListener('storage', (e) => {
    if (e.key === 'observer:colors' || e.key === null) load()
    if (e.key === 'observer:crew-theme') crew.load()
  })
})
