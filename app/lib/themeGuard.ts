// The last net under a Crew theme (ADR 0039): one that freezes or crashes the page is not tried for ever. Before a theme is drawn a mark
// is written; a few seconds after its first picture it is taken away. A page that hangs can't do that. Two marks in a row: the robots.
import { reactive } from 'vue'
import type { CrewTheme } from '#shared/crewTheme'

const KEY = 'observer:crew-trying:'
const TRIES = 2
const keyOf = (t: CrewTheme) => `${KEY}${t.id} ${t.version}`
/** How often each theme was left unfinished before this page. */
const before = new Map<string, number>()
const trying = new Set<string>()
/** Why a theme's robots are shown instead, by the theme's id (Crew theme window). */
export const themeTrouble = reactive<Record<string, 'stopped' | 'broken'>>({})

/** May this theme be drawn? Marks the try. */
export function tryTheme(t: CrewTheme): boolean {
  const key = keyOf(t)
  if (!before.has(key)) before.set(key, Number(localStorage.getItem(key)) || 0)
  if (before.get(key)! >= TRIES) { themeTrouble[t.id] = 'stopped'; return false }
  if (!trying.has(key)) { trying.add(key); localStorage.setItem(key, String(before.get(key)! + 1)) }
  return true
}
/** It is on the screen and the page still answers. */
export function themeWorks(t: CrewTheme) {
  localStorage.removeItem(keyOf(t))
  before.set(keyOf(t), 0)
  Reflect.deleteProperty(themeTrouble, t.id)
}
/** It said itself what is wrong: nothing hangs. */
export function themeBroken(t: CrewTheme) {
  localStorage.removeItem(keyOf(t))
  themeTrouble[t.id] = 'broken'
}
/** Another chance, on the user's word. */
export function forgiveTheme(id: string) {
  for (const key of Object.keys(localStorage)) if (key.startsWith(`${KEY}${id} `)) localStorage.removeItem(key)
  before.clear()
  trying.clear()
  Reflect.deleteProperty(themeTrouble, id)
}
// A window closed or reloaded in these seconds is not a crash.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const key of trying) if (localStorage.getItem(key)) { if (before.get(key)) localStorage.setItem(key, String(before.get(key))); else localStorage.removeItem(key) }
  })
}
