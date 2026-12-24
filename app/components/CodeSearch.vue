<script setup lang="ts">
// Code panel → Search (Ctrl+Shift+F): text or a regular expression across the folder's files, like VS Code's search
// view. In a git repository ignored files are left out. Results by file; a click opens the file at that line.
// Replace (the chevron): Replace all, or one file from its header, after a confirm line; POST /api/code/replace.
interface Hit { line: number, col: number, text: string }
interface Opts { q: string, case: boolean, word: boolean, regex: boolean }
interface Result { files: { path: string, hits: Hit[] }[], total: number, truncated: boolean, opts?: Opts }

// `dirty`: open files with unsaved edits in the panel (absolute, lowercased, forward slashes).
const props = defineProps<{ root: string, dirty?: string[] }>()
const emit = defineEmits<{ open: [path: string, line: number], replaced: [] }>()
const toast = useToast()

const q = ref('')
const caseSensitive = ref(false)
const word = ref(false)
const regex = ref(false)
const result = ref<Result | null>(null)
const error = ref('')
const loading = ref(false)
const folded = ref(new Set<string>())
// Nuxt UI's UInput exposes its <input> as `inputRef`.
const input = useTemplateRef<{ inputRef?: HTMLInputElement }>('input')

let seq = 0
let timer: ReturnType<typeof setTimeout> | undefined
async function run() {
  clearTimeout(timer)
  const mine = ++seq
  const text = q.value
  confirming.value = null
  if (!text.trim()) { result.value = null; error.value = ''; loading.value = false; return }
  loading.value = true
  const opts: Opts = { q: text, case: caseSensitive.value, word: word.value, regex: regex.value }
  try {
    const r = await $fetch<Result>('/api/code/search', {
      query: { root: props.root, q: text, case: opts.case ? 1 : undefined, word: opts.word ? 1 : undefined, regex: opts.regex ? 1 : undefined }
    })
    if (mine !== seq) return
    result.value = { ...r, opts }
    error.value = ''
    folded.value = new Set()
  } catch (e: any) {
    if (mine === seq) { error.value = e?.data?.statusMessage || e?.message || tr('Search failed'); result.value = null }
  } finally {
    if (mine === seq) loading.value = false
  }
}
// Searches as you type (after a short pause); Enter searches at once.
watch(q, () => { clearTimeout(timer); timer = setTimeout(run, 350) })
watch([caseSensitive, word, regex, () => props.root], run)
onBeforeUnmount(() => clearTimeout(timer))

/** Focus the box, optionally with new text (the editor's selection). */
function focus(text?: string) {
  if (text) q.value = text
  nextTick(() => { const el = input.value?.inputRef; el?.focus(); el?.select() })
}
defineExpose({ focus })

function toggleFold(path: string) {
  const s = new Set(folded.value)
  if (s.has(path)) s.delete(path)
  else s.add(path)
  folded.value = s
}

// The line around the match, the matched part marked. Long lines are cut to keep the match in view.
const matcher = computed(() => {
  if (!q.value) return null
  try {
    const src = regex.value ? q.value : q.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(word.value ? `\\b(?:${src})\\b` : src, caseSensitive.value ? '' : 'i')
  } catch { return null }
})
function parts(h: Hit): { before: string, match: string, after: string } {
  const text = h.text
  const m = matcher.value?.exec(text)
  // git grep's column counts bytes; the JS match is used when it finds one.
  const at = m ? m.index : Math.max(0, h.col - 1)
  const len = m ? m[0].length : 0
  const start = at > 16 ? at - 12 : 0
  return { before: (start ? '…' : '') + text.slice(start, at).trimStart(), match: text.slice(at, at + len), after: text.slice(at + len, at + len + 200) }
}
function fileName(p: string) { return p.split('/').pop() ?? p }

// Replace: the text shown in place of each match (with $1… when it is a regular expression), then a confirm line.
const showReplace = ref(false)
const replaceText = ref('')
const replacing = ref(false)
const confirming = ref<{ file?: string, matches: number, files: number, more: boolean, unsaved: string[] } | null>(null)
const replaceInput = useTemplateRef<{ inputRef?: HTMLInputElement }>('replaceInput')
watch(showReplace, (v) => { if (v) nextTick(() => replaceInput.value?.inputRef?.focus()); else confirming.value = null })
watch(replaceText, () => { confirming.value = null })
function replacedPart(match: string): string {
  if (!regex.value) return replaceText.value
  try { return matcher.value ? match.replace(matcher.value, replaceText.value) : replaceText.value } catch { return replaceText.value }
}
const absOf = (rel: string) => absolutePath(rel, props.root).toLowerCase()
function askReplace(file?: string) {
  const r = result.value
  if (!r?.total || !r.opts) return
  const list = file ? r.files.filter(f => f.path === file) : r.files
  const dirty = new Set(props.dirty ?? [])
  confirming.value = {
    file,
    matches: list.reduce((n, f) => n + f.hits.length, 0),
    files: list.length,
    // Truncated results (or 50 a file from git grep): the server replaces every match, more than listed.
    more: r.truncated || list.some(f => f.hits.length >= 50),
    unsaved: list.filter(f => dirty.has(absOf(f.path))).map(f => fileName(f.path))
  }
}
async function doReplace() {
  const c = confirming.value
  const o = result.value?.opts
  if (!c || !o || replacing.value) return
  replacing.value = true
  try {
    const r = await $fetch<{ files: number, replacements: number, skipped: number }>('/api/code/replace', {
      method: 'POST',
      body: { root: props.root, q: o.q, case: o.case, word: o.word, regex: o.regex, replace: replaceText.value, files: c.file ? [c.file] : undefined }
    })
    confirming.value = null
    toast.add({
      title: tr('Replaced {matches} in {files}', { matches: trn(r.replacements, '{n} match', '{n} matches'), files: trn(r.files, '{n} file', '{n} files') }),
      description: r.skipped ? tr('{n} skipped (binary, not UTF-8, a link or too large)', { n: r.skipped }) : undefined,
      icon: 'i-lucide-check',
      duration: 2500
    })
    emit('replaced')
    await run()
  } catch (e: any) {
    toast.add({ title: tr('Not replaced'), description: e?.data?.statusMessage || e?.message, color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    replacing.value = false
  }
}
function folderOf(p: string) { const i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : '' }
</script>

<template>
  <div class="h-full flex flex-col min-h-0 text-xs">
    <div class="p-2 border-b obs-border space-y-1.5">
      <div class="flex items-center gap-1">
        <button
          type="button" class="obs-search-opt self-stretch !px-0.5" :aria-expanded="showReplace" :aria-label="tr('Toggle replace')"
          :title="showReplace ? tr('Hide replace') : tr('Replace')" @click="showReplace = !showReplace"
        >
          <UIcon :name="showReplace ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5 align-[-3px]" />
        </button>
        <UInput
          ref="input" v-model="q" size="xs" class="flex-1 min-w-0" :placeholder="tr('Search in files')" :aria-label="tr('Search in files')"
          :ui="{ base: 'font-mono' }" @keydown.enter.prevent="run" @keydown.esc="q ? (q = '') : null"
        >
          <template #trailing>
            <div class="flex items-center gap-0.5 -mr-1">
              <button type="button" class="obs-search-opt" :class="caseSensitive && 'is-on'" :aria-pressed="caseSensitive" :title="tr('Match case')" @click="caseSensitive = !caseSensitive">Aa</button>
              <button type="button" class="obs-search-opt underline" :class="word && 'is-on'" :aria-pressed="word" :title="tr('Whole word')" @click="word = !word">ab</button>
              <button type="button" class="obs-search-opt" :class="regex && 'is-on'" :aria-pressed="regex" :title="tr('Regular expression')" @click="regex = !regex">.*</button>
            </div>
          </template>
        </UInput>
      </div>
      <div v-if="showReplace" class="flex items-center gap-1 pl-5">
        <UInput
          ref="replaceInput" v-model="replaceText" size="xs" class="flex-1 min-w-0" :placeholder="tr('Replace')" :aria-label="tr('Replace with')"
          :ui="{ base: 'font-mono' }" @keydown.enter.prevent="askReplace()" @keydown.esc="confirming = null"
        />
        <UButton
          size="xs" color="neutral" variant="ghost" icon="i-lucide-replace-all" :disabled="!result?.total || loading || replacing"
          :title="regex ? tr('Replace all ($1, $2… for groups)') : tr('Replace all')" :aria-label="tr('Replace all')" @click="askReplace()"
        />
      </div>
      <div v-if="confirming" class="rounded-sm border border-amber-400/60 bg-amber-50 px-2 py-1.5 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 space-y-1.5" role="alertdialog" :aria-label="tr('Confirm replace')">
        <p>
          {{ tr('Replace {matches}{more} in {where} with', {
            matches: trn(confirming.matches, '{n} match', '{n} matches'),
            more: confirming.more ? ` ${tr('(and more not listed)')}` : '',
            where: confirming.file ? fileName(confirming.file) : trn(confirming.files, '{n} file', '{n} files')
          }) }} <code class="font-mono">{{ replaceText || tr('(nothing)') }}</code>?
        </p>
        <p v-if="confirming.unsaved.length">{{ trn(confirming.unsaved.length, '{names} has unsaved edits in the panel: the file on disk changes and you choose which to keep.', '{names} have unsaved edits in the panel: the file on disk changes and you choose which to keep.', { names: confirming.unsaved.join(', ') }) }}</p>
        <div class="flex gap-1">
          <UButton size="xs" color="warning" variant="solid" :loading="replacing" :label="confirming.file ? tr('Replace in file') : tr('Replace all')" @click="doReplace" />
          <UButton size="xs" color="neutral" variant="outline" :label="tr('Cancel')" @click="confirming = null" />
        </div>
      </div>
      <p class="text-muted flex items-center gap-1 min-h-4" aria-live="polite">
        <UIcon v-if="loading" name="i-lucide-loader-circle" class="size-3 animate-spin" />
        <template v-if="error"><span class="text-error">{{ error }}</span></template>
        <template v-else-if="result">
          {{ tr('{results} in {files}', {
            results: trn(result.total, '{n} result', '{n} results', { n: `${result.total}${result.truncated ? '+' : ''}` }),
            files: trn(result.files.length, '{n} file', '{n} files')
          }) }}
          <span v-if="result.truncated">· {{ tr('first {n} shown', { n: result.total }) }}</span>
        </template>
      </p>
    </div>
    <div class="flex-1 min-h-0 overflow-y-auto py-1">
      <p v-if="result && !result.total && !loading" class="px-3 py-2 text-muted">{{ tr('No results.') }}</p>
      <div v-for="f in result?.files ?? []" :key="f.path">
        <div class="group relative flex items-center hover:bg-elevated/60">
          <button type="button" class="flex-1 min-w-0 flex items-center gap-1 px-2 py-0.5 text-left" :aria-expanded="!folded.has(f.path)" :title="f.path" @click="toggleFold(f.path)">
            <UIcon :name="folded.has(f.path) ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" class="size-3 shrink-0 text-muted" />
            <span class="font-medium truncate">{{ fileName(f.path) }}</span>
            <span class="text-muted truncate min-w-0 flex-1">{{ folderOf(f.path) }}</span>
            <span class="shrink-0 rounded px-1 bg-elevated text-muted tabular-nums">{{ f.hits.length }}</span>
          </button>
          <button
            v-if="showReplace" type="button" class="shrink-0 mr-1 px-1 rounded-sm text-muted hover:text-highlighted hover:bg-accented/60 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            :disabled="replacing" :title="tr('Replace in {name}', { name: fileName(f.path) })" :aria-label="tr('Replace in {name}', { name: fileName(f.path) })" @click="askReplace(f.path)"
          >
            <UIcon name="i-lucide-replace" class="size-3.5 align-[-3px]" />
          </button>
        </div>
        <template v-if="!folded.has(f.path)">
          <button
            v-for="h in f.hits" :key="h.line" type="button" class="w-full flex gap-2 pl-6 pr-2 py-px text-left hover:bg-elevated/60 font-mono"
            :title="`${f.path}:${h.line}`" @click="emit('open', f.path, h.line)"
          >
            <span class="shrink-0 w-7 text-right text-muted tabular-nums">{{ h.line }}</span>
            <span class="truncate min-w-0 whitespace-pre">{{ parts(h).before }}<template v-if="showReplace && result?.opts"><del class="obs-search-del">{{ parts(h).match }}</del><ins class="obs-search-ins">{{ replacedPart(parts(h).match) }}</ins></template><mark v-else class="obs-search-hit">{{ parts(h).match }}</mark>{{ parts(h).after }}</span>
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.obs-search-opt {
  font: 600 10px/1 ui-monospace, monospace;
  padding: 3px 4px;
  border-radius: 3px;
  color: var(--ui-text-muted);
}
.obs-search-opt:hover { background: var(--ui-bg-elevated); }
.obs-search-opt.is-on { color: var(--ui-text-highlighted); background: color-mix(in oklab, var(--obs-accent) 30%, transparent); outline: 1px solid var(--obs-accent); }
.obs-search-del { background: color-mix(in oklab, var(--ui-error) 22%, transparent); color: inherit; text-decoration: line-through; border-radius: 2px; }
.obs-search-ins { background: color-mix(in oklab, var(--ui-success) 25%, transparent); color: inherit; text-decoration: none; border-radius: 2px; }
.obs-search-hit { background: color-mix(in oklab, var(--obs-accent) 45%, transparent); color: inherit; border-radius: 2px; }
</style>
