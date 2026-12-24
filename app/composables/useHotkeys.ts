/** Keyboard shortcuts (Settings → Shortcuts, this browser only). Combos are written "ctrl+shift+p" ("" = off).
 *
 *  App and code panel actions: one window listener in layouts/default.vue matches a key press against these and calls
 *  whoever registered for that action (`onHotkey`); the first handler that returns true takes the key (the browser's
 *  own use of it, e.g. Ctrl+P print, is then prevented). Code panel actions come first, so a combo shared with a global
 *  one (Ctrl+Shift+O: New chat / Go to symbol) means the panel's while it has focus.
 *
 *  Editor commands (`EDITOR_KEYS`): CodeMirror's own keys, rebound in app/lib/codemirror.ts (`editorKeymap`) at the
 *  highest precedence; a changed or switched-off command no longer answers to its old key. */
export type HotkeyAction = 'codePanel' | 'gallery' | 'newChat' | 'quickOpen' | 'goToSymbol' | 'findInFile' | 'searchFiles' | 'nextTab' | 'prevTab' | 'closeTab'

export const HOTKEYS: { action: HotkeyAction, label: string, hint: string, panel?: boolean }[] = [
  { action: 'quickOpen', get label() { return tr('Go to file') }, get hint() { return tr('Find a file of the folder by name (like VS Code / Antigravity)') }, panel: true },
  { action: 'goToSymbol', get label() { return tr('Go to symbol') }, get hint() { return tr('Functions, classes and headings of the open file') }, panel: true },
  { action: 'findInFile', get label() { return tr('Find in file') }, get hint() { return tr('Search the open file (Enter for the next match)') }, panel: true },
  { action: 'searchFiles', get label() { return tr('Search in files') }, get hint() { return tr("Text or a regular expression across the folder's files (the selection is filled in)") }, panel: true },
  { action: 'nextTab', get label() { return tr('Next tab') }, get hint() { return tr('The open file tab to the right (wraps around)') }, panel: true },
  { action: 'prevTab', get label() { return tr('Previous tab') }, get hint() { return tr('The open file tab to the left (wraps around)') }, panel: true },
  { action: 'closeTab', get label() { return tr('Close tab') }, get hint() { return tr('Close the open file tab (asks when it has unsaved edits)') }, panel: true },
  { action: 'codePanel', get label() { return tr('Code panel') }, get hint() { return tr("Open or close it, at the active session's folder") } },
  { action: 'gallery', get label() { return tr('Gallery') }, get hint() { return tr('Open or close the gallery') } },
  { action: 'newChat', get label() { return tr('New chat') }, get hint() { return tr('Start Claude Code from the dashboard') } }
]
export const HOTKEY_DEFAULTS: Record<HotkeyAction, string> = {
  quickOpen: 'ctrl+p',
  goToSymbol: 'ctrl+shift+o',
  findInFile: 'ctrl+f',
  searchFiles: 'ctrl+shift+f',
  // Ctrl+Tab, Ctrl+PageUp/Down and Ctrl+W belong to the browser.
  nextTab: 'alt+pagedown',
  prevTab: 'alt+pageup',
  closeTab: 'alt+w',
  codePanel: 'ctrl+shift+e',
  gallery: 'ctrl+shift+y',
  newChat: 'ctrl+shift+o'
}

/** The code editor's commands with CodeMirror's default keys (same as VS Code for most). `search`: also works in the
 *  find box. Ids are CodeMirror's command names. */
export const EDITOR_KEYS: { id: string, label: string, key: string, search?: boolean }[] = [
  { id: 'selectNextOccurrence', get label() { return tr('Select the next match of the selection') }, key: 'ctrl+d' },
  { id: 'selectSelectionMatches', get label() { return tr('Select all matches of the selection') }, key: 'ctrl+shift+l' },
  { id: 'addCursorAbove', get label() { return tr('Add a cursor above') }, key: 'ctrl+alt+arrowup' },
  { id: 'addCursorBelow', get label() { return tr('Add a cursor below') }, key: 'ctrl+alt+arrowdown' },
  { id: 'toggleComment', get label() { return tr('Comment / uncomment line') }, key: 'ctrl+/' },
  { id: 'toggleBlockComment', get label() { return tr('Comment / uncomment block') }, key: 'alt+shift+a' },
  { id: 'moveLineUp', get label() { return tr('Move line up') }, key: 'alt+arrowup' },
  { id: 'moveLineDown', get label() { return tr('Move line down') }, key: 'alt+arrowdown' },
  { id: 'copyLineUp', get label() { return tr('Copy line up') }, key: 'alt+shift+arrowup' },
  { id: 'copyLineDown', get label() { return tr('Copy line down') }, key: 'alt+shift+arrowdown' },
  { id: 'deleteLine', get label() { return tr('Delete line') }, key: 'ctrl+shift+k' },
  { id: 'selectLine', get label() { return tr('Select line') }, key: 'alt+l' },
  { id: 'insertBlankLine', get label() { return tr('New line below') }, key: 'ctrl+enter' },
  { id: 'indentMore', get label() { return tr('Indent') }, key: 'ctrl+]' },
  { id: 'indentLess', get label() { return tr('Outdent') }, key: 'ctrl+[' },
  { id: 'cursorMatchingBracket', get label() { return tr('Go to the matching bracket') }, key: 'ctrl+shift+\\' },
  { id: 'selectParentSyntax', get label() { return tr('Expand the selection') }, key: 'ctrl+i' },
  { id: 'foldCode', get label() { return tr('Fold') }, key: 'ctrl+shift+[' },
  { id: 'unfoldCode', get label() { return tr('Unfold') }, key: 'ctrl+shift+]' },
  { id: 'foldAll', get label() { return tr('Fold all') }, key: 'ctrl+alt+[' },
  { id: 'unfoldAll', get label() { return tr('Unfold all') }, key: 'ctrl+alt+]' },
  { id: 'gotoLine', get label() { return tr('Go to line') }, key: 'ctrl+alt+g' },
  { id: 'findNext', get label() { return tr('Find next') }, key: 'ctrl+g', search: true },
  { id: 'findPrevious', get label() { return tr('Find previous') }, key: 'ctrl+shift+g', search: true },
  { id: 'undo', get label() { return tr('Undo') }, key: 'ctrl+z' },
  { id: 'redo', get label() { return tr('Redo') }, key: 'ctrl+y' }
]
const edId = (id: string) => `ed:${id}`
export const ALL_DEFAULTS: Record<string, string> = { ...HOTKEY_DEFAULTS, ...Object.fromEntries(EDITOR_KEYS.map(e => [edId(e.id), e.key])) }

const KEY = 'observer:hotkeys'
export function useHotkeys() {
  const keys = useState<Record<string, string>>('hotkeys', () => {
    let saved: Record<string, string> = {}
    if (import.meta.client) { try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') } catch {} }
    return { ...ALL_DEFAULTS, ...saved }
  })
  watch(keys, v => localStorage.setItem(KEY, JSON.stringify(v)), { deep: true })
  return keys
}
/** The editor's keys from the settings: command id → combo ("" = off). */
export const editorKeys = (keys: Record<string, string>) => Object.fromEntries(EDITOR_KEYS.map(e => [e.id, keys[edId(e.id)] ?? e.key]))

// Punctuation by physical key, so Shift doesn't turn "[" into "{".
const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Slash: '/', Backslash: '\\', Comma: ',', Period: '.', Semicolon: ';',
  Quote: "'", Minus: '-', Equal: '=', Backquote: '`'
}
/** "ctrl+shift+p" for a key press; null for a bare modifier. Letters lowercased, Ctrl and ⌘ both "ctrl". */
export function comboOf(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return null
  const k = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase()
    : e.code.startsWith('Digit') ? e.code.slice(5)
      : CODE_KEYS[e.code] ?? (e.key === ' ' ? 'space' : e.key.toLowerCase())
  return [(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', k].filter(Boolean).join('+')
}
const SHOWN: Record<string, string> = { ctrl: isMac ? '⌘' : 'Ctrl', alt: isMac ? '⌥' : 'Alt', shift: 'Shift', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: 'Enter', space: 'Space', escape: 'Esc', backspace: 'Backspace', delete: 'Delete', tab: 'Tab', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' }
/** "ctrl+shift+p" → "Ctrl+Shift+P"; "" → "Off". */
export function formatCombo(c: string): string {
  if (!c) return tr('Off')
  return c.split('+').map(p => SHOWN[p] ?? (p.length === 1 ? p.toUpperCase() : /^f\d+$/.test(p) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1))).join('+')
}
/** "ctrl+alt+arrowup" → CodeMirror's "Mod-Alt-ArrowUp". */
export function cmKey(c: string): string {
  const parts = c.split('+')
  const k = parts.pop()!
  const NAMED: Record<string, string> = { arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', enter: 'Enter', space: 'Space', escape: 'Escape', backspace: 'Backspace', delete: 'Delete', tab: 'Tab', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' }
  // Shift+letter: CodeMirror looks the press up as the capital letter first ("Alt-A"), so it is written that way, or
  // a default bound as "Alt-A" would run before ours.
  if (/^[a-z]$/.test(k) && parts.includes('shift')) return [...parts.filter(p => p !== 'shift').map(p => (p === 'ctrl' ? 'Mod' : 'Alt')), k.toUpperCase()].join('-')
  const key = NAMED[k] ?? (/^f\d+$/.test(k) ? k.toUpperCase() : k)
  return [...parts.map(p => (p === 'ctrl' ? 'Mod' : p === 'alt' ? 'Alt' : 'Shift')), key].join('-')
}
/** A combo that can't clash with typing: has Ctrl or Alt, or is a function key. */
export const usableCombo = (c: string) => /(^|\+)(ctrl|alt)\+/.test(c) || /(^|\+)f\d{1,2}$/.test(c)
/** Keys the browser or Windows keep for themselves: a page never sees them, so they can't be recorded or used. */
const RESERVED = new Set([
  // the browser: tabs and windows, developer tools
  'ctrl+w', 'ctrl+f4', 'ctrl+t', 'ctrl+n', 'ctrl+shift+t', 'ctrl+shift+n', 'ctrl+shift+w', 'ctrl+shift+q', 'ctrl+tab', 'ctrl+shift+tab',
  'ctrl+pageup', 'ctrl+pagedown', 'ctrl+shift+pageup', 'ctrl+shift+pagedown', 'ctrl+1', 'ctrl+2', 'ctrl+3', 'ctrl+4', 'ctrl+5',
  'ctrl+6', 'ctrl+7', 'ctrl+8', 'ctrl+9', 'ctrl+shift+i', 'ctrl+shift+j', 'ctrl+shift+c', 'f12', 'ctrl+shift+delete',
  // macOS (Ctrl and ⌘ are the same key here)
  ...(isMac ? ['ctrl+q', 'ctrl+h', 'ctrl+m', 'ctrl+space', 'ctrl+`'] : []),
  // Windows
  'alt+f4', 'alt+tab', 'alt+shift+tab', 'ctrl+alt+tab', 'alt+escape', 'alt+space', 'ctrl+escape', 'ctrl+shift+escape', 'ctrl+alt+delete'
])
/** Why a combo can't be used, or null when it can. `win`: the Windows key was held (Windows keeps those). */
export function blockedCombo(c: string, win = false): string | null {
  if (win) return tr('The Windows key belongs to Windows; use Ctrl or Alt.')
  if (RESERVED.has(c)) return tr('{combo} belongs to the browser or {system}; pick another.', { combo: formatCombo(c), system: systemName })
  if (!usableCombo(c)) return tr('{combo}: add {ctrl} or {alt} (or use F1–F12), so it can\'t clash with typing.', { combo: formatCombo(c), ctrl: SHOWN.ctrl, alt: SHOWN.alt })
  return null
}

type Handler = () => boolean | void
const handlers = new Map<HotkeyAction, Set<Handler>>()
/** Register for an action while the calling component lives. Return false to let the key go on (not handled). */
export function onHotkey(action: HotkeyAction, fn: Handler) {
  if (!handlers.has(action)) handlers.set(action, new Set())
  handlers.get(action)!.add(fn)
  onBeforeUnmount(() => handlers.get(action)?.delete(fn))
}
/** Set while Settings records a new combo: nothing fires. */
export const hotkeyRecording = ref(false)
export function dispatchHotkey(e: KeyboardEvent, keys: Record<string, string>): boolean {
  if (hotkeyRecording.value) return false
  const c = comboOf(e)
  if (!c) return false
  for (const h of HOTKEYS) { // panel actions first (list order)
    if (keys[h.action] !== c) continue
    for (const fn of handlers.get(h.action) ?? []) {
      if (fn() !== false) return true
    }
  }
  return false
}
