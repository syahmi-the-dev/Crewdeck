// The code panel's editor: CodeMirror 6 with the basic IDE setup (line numbers, folding, search, brackets, history),
// the language picked from the file name (loaded on demand), light/dark themes, and a highlighted line range that can
// dim the rest. Imported only when the panel opens.
import { EditorView, basicSetup } from 'codemirror'
import { Compartment, EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, type KeyBinding, type Command, keymap, lineNumbers } from '@codemirror/view'
import { LanguageDescription, foldAll, foldCode, unfoldAll, unfoldCode } from '@codemirror/language'
import {
  addCursorAbove, addCursorBelow, copyLineDown, copyLineUp, cursorMatchingBracket, deleteLine, indentLess, indentMore,
  insertBlankLine, moveLineDown, moveLineUp, redo, selectLine, selectParentSyntax, toggleBlockComment, toggleComment, undo
} from '@codemirror/commands'
import { findNext, findPrevious, gotoLine, openSearchPanel, selectNextOccurrence, selectSelectionMatches } from '@codemirror/search'
import { languages } from '@codemirror/language-data'
import { oneDark } from '@codemirror/theme-one-dark'

const setFocus = StateEffect.define<{ from: number, to: number } | null>()
const focusLine = Decoration.line({ class: 'cm-obs-focus' })
const focusField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(setFocus)) continue
      if (!e.value) return Decoration.none
      const doc = tr.state.doc
      const from = Math.max(1, Math.min(e.value.from, doc.lines))
      const to = Math.max(from, Math.min(e.value.to, doc.lines))
      const ranges = []
      for (let n = from; n <= to; n++) ranges.push(focusLine.range(doc.line(n).from))
      deco = Decoration.set(ranges)
    }
    return deco
  },
  provide: f => EditorView.decorations.from(f)
})

// Git view: each line marked added or removed (the whole file of a combined diff, read-only).
const setDiff = StateEffect.define<('add' | 'del' | null)[] | null>()
const addLine = Decoration.line({ class: 'cm-obs-add' })
const delLine = Decoration.line({ class: 'cm-obs-del' })
const diffField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(setDiff)) continue
      if (!e.value) return Decoration.none
      const doc = tr.state.doc
      const ranges = []
      for (let n = 1; n <= Math.min(doc.lines, e.value.length); n++) {
        const k = e.value[n - 1]
        if (k) ranges.push((k === 'add' ? addLine : delLine).range(doc.line(n).from))
      }
      deco = Decoration.set(ranges)
    }
    return deco
  },
  provide: f => EditorView.decorations.from(f)
})

// Git view: the gutter shows the file's own line numbers (blank on removed lines), set when the diff is loaded.
const fileLines = StateField.define<(number | null)[] | null>({ create: () => null, update: v => v })
const numbers = lineNumbers({ formatNumber: (n, state) => { const m = state.field(fileLines, false); return m ? String(m[n - 1] ?? '') : String(n) } })

const lightTheme = EditorView.theme({
  '&': { backgroundColor: 'var(--obs-surface)' },
  '.cm-gutters': { backgroundColor: 'var(--obs-surface)', borderRight: '1px solid var(--ui-border)' }
})
const baseTheme = EditorView.baseTheme({
  '&': { height: '100%', fontSize: '12.5px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', lineHeight: '1.55' },
  '.cm-obs-focus': { backgroundColor: 'rgb(163 230 53 / 0.14)' },
  '.cm-obs-add': { backgroundColor: 'rgb(34 197 94 / 0.16)', boxShadow: 'inset 3px 0 rgb(34 197 94 / 0.8)' },
  '.cm-obs-del': { backgroundColor: 'rgb(239 68 68 / 0.16)', boxShadow: 'inset 3px 0 rgb(239 68 68 / 0.8)', textDecoration: 'line-through', textDecorationColor: 'rgb(239 68 68 / 0.45)' },
  '&.cm-obs-dim .cm-line:not(.cm-obs-focus)': { opacity: '0.38' }
})

// Settings → Shortcuts → Editor: CodeMirror's commands on the keys chosen there. Bound above basicSetup's keymaps; a
// command moved to another key (or switched off) has its old key swallowed, so it no longer runs there.
const COMMANDS: Record<string, Command> = {
  selectNextOccurrence, selectSelectionMatches, addCursorAbove, addCursorBelow, toggleComment, toggleBlockComment,
  moveLineUp, moveLineDown, copyLineUp, copyLineDown, deleteLine, selectLine, insertBlankLine, indentMore, indentLess,
  cursorMatchingBracket, selectParentSyntax, foldCode, unfoldCode, foldAll, unfoldAll, gotoLine, findNext, findPrevious, undo, redo, openSearchPanel
}
/** Command id → its key now and its default key (CodeMirror key names, "" = off). */
export type EditorKeys = Record<string, { now: string, was: string, search?: boolean }>
function editorKeymap(keys: EditorKeys): Extension {
  const bound: KeyBinding[] = []
  const taken = new Set<string>()
  for (const [id, k] of Object.entries(keys)) {
    const run = COMMANDS[id]
    if (!run || !k.now || k.now === k.was) continue
    bound.push({ key: k.now, run, preventDefault: true, scope: k.search ? 'editor search-panel' : 'editor' })
    taken.add(k.now)
  }
  for (const k of Object.values(keys)) {
    if (k.now !== k.was && k.was && !taken.has(k.was)) bound.push({ key: k.was, run: () => true, preventDefault: true, scope: k.search ? 'editor search-panel' : 'editor' })
  }
  return Prec.highest(keymap.of(bound))
}

export interface CodeEditor {
  view: EditorView
  /** New file: replaces the document and its undo history. */
  load: (text: string, fileName: string, readOnly?: boolean, kinds?: ('add' | 'del' | null)[]) => Promise<void>
  focusLines: (from: number | null, to: number | null) => void
  /** Git view: mark each line added / removed (null = plain); scrolls to the first change. */
  markDiff: (kinds: ('add' | 'del' | null)[] | null) => void
  /** Git view: move to the start of the next (1) or previous (-1) block of changed lines. False when there is none. */
  jumpChange: (dir: 1 | -1) => boolean
  setDim: (on: boolean) => void
  /** Go to symbol / quick open: cursor to the start of that line, scrolled near the top, editor focused. */
  goTo: (line: number) => void
  /** Find in file: the search box (the selected word filled in). */
  openSearch: () => void
  setKeys: (keys: EditorKeys) => void
  setDark: (dark: boolean) => void
  text: () => string
  destroy: () => void
}

export function createEditor(parent: HTMLElement, opts: { dark: boolean, keys?: EditorKeys, onChange: () => void, onSave: () => void, onEscape?: () => boolean }): CodeEditor {
  const keysC = new Compartment()
  const lang = new Compartment()
  const theme = new Compartment()
  const ro = new Compartment()
  // A class on the editor's root through its own facet: CodeMirror rewrites classes set by hand.
  const dimmed = new Compartment()
  let dimOn = false
  const dimExt = () => (dimOn ? EditorView.editorAttributes.of({ class: 'cm-obs-dim' }) : [])
  const extensions = (): Extension[] => [
    keysC.of(editorKeymap(opts.keys ?? {})),
    basicSetup,
    numbers,
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { opts.onSave(); return true } },
      // After the search panel's own Esc (basicSetup comes first): clears the highlight when there is one.
      { key: 'Escape', run: () => opts.onEscape?.() ?? false }
    ]),
    lang.of([]),
    theme.of(opts.dark ? oneDark : lightTheme),
    ro.of(EditorState.readOnly.of(false)),
    dimmed.of(dimExt()),
    focusField,
    diffField,
    baseTheme,
    EditorView.updateListener.of((u) => { if (u.docChanged) opts.onChange() })
  ]
  const view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: extensions() }) })
  let loadSeq = 0
  let diffKinds: ('add' | 'del' | null)[] | null = null

  return {
    view,
    async load(text, fileName, readOnly = false, kinds) {
      const seq = ++loadSeq
      let n = 0
      const map = kinds ? kinds.map(k => (k === 'del' ? null : ++n)) : null
      view.setState(EditorState.create({ doc: text, extensions: [...extensions(), fileLines.init(() => map)] }))
      view.dispatch({ effects: [theme.reconfigure(opts.dark ? oneDark : lightTheme), ro.reconfigure(EditorState.readOnly.of(readOnly))] })
      const desc = LanguageDescription.matchFilename(languages, fileName)
        ?? (/^\.env(\.|$)/.test(fileName) ? LanguageDescription.matchLanguageName(languages, 'properties') : null)
      if (!desc) return
      const support = await desc.load().catch(() => null)
      if (support && seq === loadSeq) view.dispatch({ effects: lang.reconfigure(support) })
    },
    focusLines(from, to) {
      view.dispatch({ effects: setFocus.of(from ? { from, to: to ?? from } : null) })
      if (!from) return
      const line = view.state.doc.line(Math.max(1, Math.min(from, view.state.doc.lines)))
      view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) })
    },
    markDiff(kinds) {
      diffKinds = kinds
      view.dispatch({ effects: setDiff.of(kinds) })
      const first = kinds?.findIndex(k => k) ?? -1
      if (first >= 0) view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(first + 1).from, { y: 'start', yMargin: 60 }) })
    },
    jumpChange(dir) {
      const k = diffKinds
      if (!k) return false
      const cur = view.state.doc.lineAt(view.state.selection.main.head).number - 1
      const starts = k.flatMap((v, i) => (v && (i === 0 || !k[i - 1]) ? [i] : []))
      const to = dir > 0 ? starts.find(i => i > cur) : starts.reverse().find(i => i < cur)
      if (to == null) return false
      const pos = view.state.doc.line(to + 1).from
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
      return true
    },
    goTo(line) {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
      const at = l.from + (/^\s*/.exec(l.text)?.[0].length ?? 0)
      view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 80 }) })
      view.focus()
    },
    setKeys(keys) {
      opts.keys = keys
      view.dispatch({ effects: keysC.reconfigure(editorKeymap(keys)) })
    },
    openSearch() {
      view.focus()
      openSearchPanel(view)
    },
    setDim(on) {
      dimOn = on
      view.dispatch({ effects: dimmed.reconfigure(dimExt()) })
    },
    setDark(dark) {
      opts.dark = dark
      view.dispatch({ effects: theme.reconfigure(dark ? oneDark : lightTheme) })
    },
    text: () => view.state.doc.toString(),
    destroy: () => view.destroy()
  }
}
