<script setup lang="ts">
// The code panel's picker, like VS Code's: Go to file (Ctrl+P) and Go to symbol (Ctrl+Shift+O). Type to filter
// (letters in order, not necessarily together: "cpv" finds CodePanel.vue), ↑/↓ to move, Enter to open, Esc to close.
export interface PaletteItem { key: string, label: string, detail?: string, icon?: string, line?: number }

const props = defineProps<{ items: PaletteItem[], placeholder: string, loading?: boolean, empty?: string, keepOrder?: boolean }>()
const emit = defineEmits<{ pick: [PaletteItem], close: [] }>()
const q = ref('')
const index = ref(0)
const input = useTemplateRef<HTMLInputElement>('input')
const list = useTemplateRef<HTMLElement>('list')
onMounted(() => input.value?.focus())

/** Score of `query` as a subsequence of `text` (higher is better) and the matched positions; null when it isn't one.
 *  Bonus for runs, for the start of a word, and for a match in the file name (after the last "/"). */
function fuzzy(query: string, text: string): { score: number, at: number[] } | null {
  const t = text.toLowerCase()
  const base = t.lastIndexOf('/') + 1
  let score = 0
  let prev = -2
  const at: number[] = []
  let from = 0
  for (const ch of query) {
    const i = t.indexOf(ch, from)
    if (i < 0) return null
    at.push(i)
    score += 1 + (i === prev + 1 ? 3 : 0) + (i === 0 || /[\s/._\-]/.test(text[i - 1]!) || (text[i] !== t[i] && text[i - 1] === t[i - 1]) ? 2 : 0) + (i >= base ? 1 : 0)
    prev = i
    from = i + 1
  }
  // The whole query inside the file name ("cpv" → CodePanel.vue) ranks above a match spread over folders.
  let j = 0
  for (const ch of t.slice(base)) if (ch === query[j]) j++
  if (j === query.length) score += 8
  return { score: score - text.length * 0.01, at }
}
const shown = computed(() => {
  const query = q.value.trim().toLowerCase().replace(/\s+/g, '')
  if (!query) return props.items.slice(0, 200).map(item => ({ item, at: [] as number[] }))
  const out: { item: PaletteItem, at: number[], score: number }[] = []
  for (const item of props.items) {
    const m = fuzzy(query, item.label)
    if (m) out.push({ item, ...m })
  }
  if (!props.keepOrder) out.sort((a, b) => b.score - a.score)
  return out.slice(0, 200)
})
watch(q, () => { index.value = 0 })
function move(d: number) {
  const n = shown.value.length
  if (!n) return
  index.value = (index.value + d + n) % n
  nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Enter') { e.preventDefault(); const s = shown.value[index.value]; if (s) emit('pick', s.item) }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); emit('close') }
}
/** The label split into marked (matched) and plain parts. */
function parts(label: string, at: number[]) {
  const set = new Set(at)
  const out: { t: string, hit: boolean }[] = []
  for (let i = 0; i < label.length; i++) {
    const hit = set.has(i)
    const last = out.at(-1)
    if (last && last.hit === hit) last.t += label[i]
    else out.push({ t: label[i]!, hit })
  }
  return out
}
</script>

<template>
  <div class="absolute inset-x-0 top-2 z-20 mx-auto w-[min(560px,calc(100%-1rem))] rounded-md border obs-border bg-[var(--obs-surface)] shadow-xl" role="dialog" :aria-label="placeholder" @focusout="(e: FocusEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) emit('close') }">
    <div class="flex items-center gap-2 px-2.5 h-9 border-b obs-border">
      <UIcon :name="loading ? 'i-lucide-loader' : 'i-lucide-search'" class="size-4 text-dimmed shrink-0" :class="loading ? 'animate-spin' : ''" />
      <input
        ref="input" v-model="q" type="text" :placeholder="placeholder" class="flex-1 min-w-0 bg-transparent text-[13px] text-highlighted placeholder:text-dimmed outline-none"
        role="combobox" aria-expanded="true" aria-controls="obs-palette-list" autocomplete="off" spellcheck="false" @keydown="onKey"
      >
    </div>
    <ul id="obs-palette-list" ref="list" role="listbox" class="max-h-[min(420px,60vh)] overflow-y-auto py-1">
      <li
        v-for="(s, i) in shown" :key="s.item.key" role="option" :aria-selected="i === index"
        class="flex items-center gap-2 px-2.5 h-7 cursor-pointer text-[12.5px]" :class="i === index ? 'bg-[var(--obs-accent-soft)]' : 'hover:bg-elevated'"
        @mousedown.prevent @mousemove="index = i" @click="emit('pick', s.item)"
      >
        <UIcon v-if="s.item.icon" :name="s.item.icon" class="size-3.5 shrink-0 text-dimmed" />
        <span class="min-w-0 truncate font-mono text-highlighted"><template v-for="(p, j) in parts(s.item.label, s.at)" :key="j"><b v-if="p.hit" class="text-[var(--obs-accent-strong,var(--ui-primary))] font-semibold">{{ p.t }}</b><template v-else>{{ p.t }}</template></template></span>
        <span v-if="s.item.detail" class="ml-auto shrink-0 pl-3 truncate max-w-[45%] text-[11px] text-dimmed tnum">{{ s.item.detail }}</span>
      </li>
      <li v-if="!shown.length" class="px-3 py-3 text-xs text-muted">{{ loading ? tr('Loading…') : (empty || tr('Nothing matches')) }}</li>
    </ul>
  </div>
</template>
