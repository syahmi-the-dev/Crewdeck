<script setup lang="ts">
// Code panel → Git (read-only): the current branch's newest commits on top, the files changed across the selected
// ones at the bottom, as one combined diff like a merge request. Click selects one; Ctrl+click adds or removes one;
// Shift+click selects a range. Picking a file shows its changes in the editor.
interface Commit { hash: string, short: string, author: string, date: number, subject: string }
interface Log { repo: false }
interface RepoLog { repo: true, top: string, branch: string | null, dirty: boolean, commits: Commit[] }
interface GitFile { path: string, oldPath: string | null, status: string }
export interface GitPick { root: string, from: string, to: string, path: string, oldPath: string | null, label: string, abs: string }

// `busy`: the `current` file's changes are still loading (it is marked at once, with a spinner).
const props = defineProps<{ root: string, current: string | null, busy?: boolean }>()
const emit = defineEmits<{ open: [GitPick] }>()

const { data: settings } = useFetch<{ gitCommits: number }>('/api/settings', { key: 'code-git-settings' })
const log = ref<Log | RepoLog | null>(null)
const error = ref('')
const loading = ref(false)
async function loadLog() {
  loading.value = true
  error.value = ''
  try {
    log.value = await $fetch<Log | RepoLog>('/api/git/log', { query: { root: props.root, limit: settings.value?.gitCommits ?? 30 } })
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || tr('Could not read the repository')
  } finally {
    loading.value = false
  }
}

// Rows: "worktree" (uncommitted changes) first when there are any, then commits newest first.
const rows = computed(() => {
  const l = log.value
  if (!l?.repo) return []
  return [...(l.dirty ? [{ id: 'worktree', short: '', subject: tr('Uncommitted changes'), author: '', date: 0 }] : []),
    ...l.commits.map(c => ({ id: c.hash, short: c.short, subject: c.subject, author: c.author, date: c.date }))]
})
const selected = ref<string[]>([])
let anchor = -1
function pick(i: number, e: MouseEvent) {
  const id = rows.value[i]!.id
  if (e.shiftKey && anchor >= 0) {
    const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)]
    selected.value = rows.value.slice(a, b + 1).map(r => r.id)
  } else if (e.ctrlKey || e.metaKey) {
    selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id]
    anchor = i
  } else {
    selected.value = [id]
    anchor = i
  }
}

// The selection's ends: newest (smallest row index) and oldest; the diff runs from the oldest's parent to the newest.
const span = computed(() => {
  const idx = selected.value.map(id => rows.value.findIndex(r => r.id === id)).filter(i => i >= 0).sort((a, b) => a - b)
  if (!idx.length) return null
  return { to: rows.value[idx[0]!]!.id, from: rows.value[idx.at(-1)!]!.id, count: idx.length, gaps: idx.at(-1)! - idx[0]! + 1 !== idx.length }
})
const files = ref<GitFile[] | null>(null)
const filesLoading = ref(false)
let call = 0
watch(span, async (s) => {
  const mine = ++call
  files.value = null
  if (!s || !log.value?.repo) return
  filesLoading.value = true
  try {
    const r = await $fetch<GitFile[]>('/api/git/files', { query: { root: props.root, from: s.from, to: s.to } })
    if (mine === call) files.value = r
  } catch (e: any) {
    if (mine === call) error.value = e?.data?.statusMessage || e?.message || tr('Could not list the changes')
  } finally {
    if (mine === call) filesLoading.value = false
  }
})
// Declared after `selected` and `files`: an immediate watch runs at once.
// A string, so the settings answer arriving (unset → 30) doesn't read the log a second time.
watch(() => `${props.root}|${settings.value?.gitCommits ?? 30}`, () => { selected.value = []; files.value = null; loadLog() }, { immediate: true })
function openFile(f: GitFile) {
  const s = span.value
  if (!s || !log.value?.repo) return
  const label = s.from === s.to ? (s.to === 'worktree' ? tr('uncommitted') : rows.value.find(r => r.id === s.to)!.short) : tr('{n} selected', { n: s.count })
  emit('open', { root: props.root, from: s.from, to: s.to, path: f.path, oldPath: f.oldPath, label, abs: `${log.value.top}/${f.path}` })
}
const STATUS: Record<string, { label: string, cls: string }> = {
  A: { label: 'A', cls: 'text-green-600 dark:text-green-400' },
  M: { label: 'M', cls: 'text-amber-600 dark:text-amber-400' },
  D: { label: 'D', cls: 'text-red-600 dark:text-red-400' },
  R: { label: 'R', cls: 'text-sky-600 dark:text-sky-400' },
  C: { label: 'C', cls: 'text-sky-600 dark:text-sky-400' }
}
const fullPath = (p: string) => log.value?.repo ? `${log.value.top}/${p}`.toLowerCase() : ''
const when = (ts: number) => new Date(ts).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
</script>

<template>
  <div class="h-full flex flex-col min-h-0 text-[12.5px]">
    <div class="h-8 shrink-0 flex items-center gap-1.5 px-2 border-b obs-border">
      <UIcon name="i-lucide-git-branch" class="size-3.5 shrink-0 text-dimmed" />
      <span class="min-w-0 truncate text-highlighted" :title="log?.repo ? log.top : ''">{{ log?.repo ? (log.branch ?? tr('detached')) : 'Git' }}</span>
      <UButton class="ml-auto" size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loading" :aria-label="tr('Refresh')" :title="tr('Refresh')" @click="loadLog" />
    </div>
    <p v-if="error" class="px-2 py-1.5 text-error break-words">{{ error }}</p>
    <p v-if="loading && !log" class="p-3 text-muted inline-flex items-center gap-2" role="status"><UIcon name="i-lucide-loader" class="size-3.5 animate-spin" />{{ tr('Reading the repository…') }}</p>
    <p v-else-if="log && !log.repo" class="p-3 text-muted">{{ tr('This folder is not a git repository.') }}</p>

    <template v-else-if="log?.repo">
      <!-- Top: commits -->
      <ul class="flex-1 min-h-0 overflow-y-auto select-none" role="listbox" :aria-label="tr('Commits')" aria-multiselectable="true">
        <li
          v-for="(r, i) in rows" :key="r.id" role="option" :aria-selected="selected.includes(r.id)"
          class="px-2 py-1 cursor-pointer border-b border-[var(--ui-border-muted)]"
          :class="selected.includes(r.id) ? 'bg-[var(--obs-accent-soft)]' : 'hover:bg-elevated'"
          @click="pick(i, $event)"
        >
          <div class="truncate text-highlighted" :class="r.id === 'worktree' ? 'italic' : ''" :title="r.subject">{{ r.subject }}</div>
          <div v-if="r.id !== 'worktree'" class="flex gap-1.5 text-[11px] text-dimmed"><span class="font-mono">{{ r.short }}</span><span class="truncate">{{ r.author }}</span><span class="ml-auto shrink-0">{{ when(r.date) }}</span></div>
        </li>
        <li v-if="!rows.length" class="p-3 text-muted">{{ tr('No commits yet.') }}</li>
      </ul>

      <!-- Bottom: files changed across the selection -->
      <div class="flex-1 min-h-0 flex flex-col border-t obs-border">
        <div class="h-7 shrink-0 flex items-center px-2 text-[11px] text-dimmed border-b obs-border">
          <template v-if="span">{{ tr('{n} files changed', { n: files?.length ?? '…' }) }}<template v-if="span.count > 1"> · {{ tr('{n} commits combined', { n: span.count }) }}</template><template v-if="span.gaps"> {{ tr('(with those between)') }}</template></template>
          <template v-else>{{ tr('Select commits to see their changes') }}</template>
        </div>
        <ul class="flex-1 min-h-0 overflow-y-auto" :aria-label="tr('Changed files')">
          <li v-for="f in files ?? []" :key="f.path">
            <button
              type="button" class="w-full flex items-center gap-1.5 px-2 py-0.5 text-left"
              :class="current?.toLowerCase() === fullPath(f.path) ? 'bg-[var(--obs-accent-soft)] text-highlighted' : 'hover:bg-elevated'"
              :title="f.oldPath ? `${f.oldPath} → ${f.path}` : f.path" @click="openFile(f)"
            >
              <UIcon v-if="busy && current?.toLowerCase() === fullPath(f.path)" name="i-lucide-loader" class="w-3 size-3 shrink-0 animate-spin text-muted" />
              <span v-else class="w-3 shrink-0 font-mono font-semibold" :class="STATUS[f.status]?.cls">{{ STATUS[f.status]?.label ?? f.status }}</span>
              <span class="truncate">{{ f.path.split('/').pop() }}</span>
              <span class="min-w-0 truncate text-[11px] text-dimmed">{{ f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '' }}</span>
            </button>
          </li>
          <li v-if="filesLoading" class="p-2 text-muted inline-flex items-center gap-2" role="status"><UIcon name="i-lucide-loader" class="size-3.5 animate-spin" />{{ tr('Reading the changes…') }}</li>
        </ul>
      </div>
    </template>
  </div>
</template>
