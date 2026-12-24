// Pinned sessions (browser-local, localStorage `observer:pins`): they lead the Live board in Crew, List and Graph,
// in the order they were pinned, and stay on it while Idle.
const KEY = 'observer:pins'

export function usePins() {
  const pins = useState<string[]>('observer-pins', () => {
    if (!import.meta.client) return []
    try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((x: unknown) => typeof x === 'string') } catch { return [] }
  })
  const isPinned = (id: string) => pins.value.includes(id)
  function toggle(id: string) {
    // shortcut: keeps the 30 newest pins and never drops ids of sessions gone from the board; prune if that grows.
    pins.value = isPinned(id) ? pins.value.filter(x => x !== id) : [...pins.value, id].slice(-30)
    localStorage.setItem(KEY, JSON.stringify(pins.value))
  }
  return { pins, isPinned, toggle }
}
