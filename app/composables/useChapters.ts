// Replies pinned as chapters of a conversation (browser-local, localStorage `observer:chapters`), like Claude Desktop:
// the menu at the conversation's top right jumps to them (ChatChapters.vue). `key` = the reply's ChatEntry key.
export interface Chapter { key: string, title: string, ts: number }
const KEY = 'observer:chapters'

export function useChapters(sessionId: Ref<string>) {
  const all = useState<Record<string, Chapter[]>>('observer-chapters', () => {
    if (!import.meta.client) return {}
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') ?? {} } catch { return {} }
  })
  const chapters = computed(() => all.value[sessionId.value] ?? [])
  const isChapter = (key: string) => chapters.value.some(c => c.key === key)
  function toggle(c: Chapter) {
    const next = isChapter(c.key) ? chapters.value.filter(x => x.key !== c.key) : [...chapters.value, c].sort((a, b) => a.ts - b.ts)
    const { [sessionId.value]: _, ...others } = all.value
    // shortcut: the 50 sessions pinned in last are kept; move to the database if chapters must outlive this browser.
    all.value = Object.fromEntries([...Object.entries(others), ...(next.length ? [[sessionId.value, next] as const] : [])].slice(-50))
    localStorage.setItem(KEY, JSON.stringify(all.value))
  }
  return { chapters, isChapter, toggle }
}
