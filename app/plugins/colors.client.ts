// The user's colours are there before the first page is drawn, and follow a change made in another window.
export default defineNuxtPlugin(() => {
  const { load } = useColors()
  load()
  window.addEventListener('storage', (e) => { if (e.key === 'observer:colors' || e.key === null) load() })
})
