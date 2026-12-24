// Languages (ADR 0038). The English text is the key: tr('Your turn'). A text that a language file does not have shows in English.
// Choosing a language loads the page again, so tr() is a plain lookup. One rule follows from that: a constant outside a component
// is made before the language is known, so its text is a getter: { get label() { return tr('Failed') } }.

import { serverText } from '../../shared/serverTexts.ts' // relative: the tests read this file without Nuxt

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'ms', name: 'Bahasa Melayu' },
  { code: 'zh-CN', name: '简体中文' }
]
const FILES: Record<string, () => Promise<{ default: Record<string, string> }>> = {
  'id': () => import('../locales/id.json'),
  'ms': () => import('../locales/ms.json'),
  'zh-CN': () => import('../locales/zh-CN.json')
}
const KEY = 'observer:language'

let words: Record<string, string> = {}
let code = 'en'

const fill = (text: string, values?: Record<string, unknown>) => (values ? text.replace(/\{(\w+)\}/g, (all, k) => (k in values ? String(values[k]) : all)) : text)

/** The text in the chosen language; `{name}` in it is filled from `values`. Always a written-out text, so scripts/i18n.mjs finds it. */
export const tr = (text: string, values?: Record<string, unknown>) => fill((Object.hasOwn(words, text) && words[text]) || text, values)
/** `one` for exactly 1, else `many`; both get `{n}`. */
export const trn = (n: number, one: string, many: string, values?: Record<string, unknown>) => tr(n === 1 ? one : many, { n, ...values })

/** A text the server wrote (activity line, status, error), in the chosen language. */
export const trServer = (text: string) => (code === 'en' ? text : serverText(text, words))
/** What went wrong in a call to the server: its own words, else `fallback`, else the browser's. */
export const errorText = (e: any, fallback?: string): string => trServer(e?.data?.statusMessage || e?.statusMessage || fallback || e?.message || '')

export const language = () => code
/** For dates and numbers. English: the browser's own way, as before there were languages. */
export const dateLocale = () => (code === 'en' ? undefined : code)

/** Before the first page is drawn (plugins/look.client.ts). */
export async function loadLanguage() {
  const wanted = localStorage.getItem(KEY) ?? 'en'
  if (!FILES[wanted]) return
  try {
    words = (await FILES[wanted]()).default
    code = wanted
  } catch { /* stays English */ }
}
export function chooseLanguage(next: string) {
  localStorage.setItem(KEY, next)
  location.reload()
}
