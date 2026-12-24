import { CREW_RANDOM, crewDraw, type CrewChoice, type CrewTheme, type CrewThemes } from '#shared/crewTheme'

let first: Promise<void> | null = null

/** Crew themes (robot button in the top bar; server/utils/crewThemes.ts): what is installed, and who acts for whom. */
export function useCrewThemes() {
  const data = useState<CrewThemes>('crew-themes', () => ({ current: { captain: '', bolt: '' }, installed: [], list: [] }))
  async function load() { data.value = await $fetch<CrewThemes>('/api/crew-themes') }
  /** Before the first robot is drawn. Without an answer the robots stay. */
  const ready = () => (first ??= load().catch(() => { first = null }))
  /** `who`: the agent's id, for Random. null = the robots. */
  function themeFor(kind: 'captain' | 'bolt', who = ''): CrewTheme | null {
    const { current, installed } = data.value
    const id = current[kind] === CREW_RANDOM ? crewDraw(who, ['', ...installed.map(t => t.id)]) : current[kind]
    return installed.find(t => t.id === id) ?? null
  }

  function take(next: CrewThemes) {
    data.value = next
    localStorage.setItem('observer:crew-theme', String(Date.now())) // tells the other windows
  }
  const choose = async (choice: Partial<CrewChoice>) => take(await $fetch<CrewThemes>('/api/crew-themes/current', { method: 'PUT', body: choice }))
  const remove = async (id: string) => take(await $fetch<CrewThemes>(`/api/crew-themes/${encodeURIComponent(id)}`, { method: 'DELETE' }))
  async function install(source: { repo: string } | { folder: string }) {
    const r = await $fetch<{ id: string, unchanged: boolean, themes: CrewThemes }>('/api/crew-themes/install', { method: 'POST', body: source })
    take(r.themes)
    return r
  }
  return { data, load, ready, themeFor, choose, remove, install }
}
