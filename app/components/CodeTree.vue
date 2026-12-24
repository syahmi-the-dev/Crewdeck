<script setup lang="ts">
// The code panel's folder tree, from the session's working folder. Folders load one level at a time when opened;
// everything is listed except .git and node_modules. The open file is marked and its folders are opened.
const props = defineProps<{ root: string, current: string | null }>()
const emit = defineEmits<{ open: [path: string] }>()

interface Entry { name: string, dir: boolean }
const children = ref(new Map<string, Entry[] | 'loading' | 'error'>())
const expanded = ref(new Set<string>())
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
const key = (p: string) => norm(p).toLowerCase()

async function load(dir: string) {
  const k = key(dir)
  if (children.value.has(k) && children.value.get(k) !== 'error') return
  children.value = new Map(children.value).set(k, 'loading')
  try {
    const list = await $fetch<Entry[]>('/api/code/tree', { query: { dir } })
    children.value = new Map(children.value).set(k, list)
  } catch {
    children.value = new Map(children.value).set(k, 'error')
  }
}
function toggle(dir: string) {
  const k = key(dir)
  const next = new Set(expanded.value)
  if (next.has(k)) next.delete(k)
  else {
    next.add(k)
    load(dir)
  }
  expanded.value = next
}

// Rows to draw: a depth-first walk over the opened folders.
const rows = computed(() => {
  const out: { path: string, name: string, dir: boolean, depth: number, state?: 'loading' | 'error' }[] = []
  const walk = (dir: string, depth: number) => {
    const list = children.value.get(key(dir))
    if (list === 'loading' || list === 'error') {
      out.push({ path: `${dir}/…`, name: list === 'loading' ? tr('Loading…') : tr('Could not read this folder'), dir: false, depth, state: list })
      return
    }
    for (const e of list ?? []) {
      const path = `${norm(dir)}/${e.name}`
      out.push({ path, name: e.name, dir: e.dir, depth })
      if (e.dir && expanded.value.has(key(path))) walk(path, depth + 1)
    }
  }
  if (props.root) walk(props.root, 0)
  return out
})

// A new root: start fresh. The open file: open the folders down to it (when it is inside the root).
watch(() => props.root, (r) => {
  children.value = new Map()
  expanded.value = new Set()
  if (r) load(r)
}, { immediate: true })
watch(() => props.current, async (c) => {
  if (!c || !props.root) return
  const root = norm(props.root)
  const file = norm(c)
  if (!file.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return
  const parts = file.slice(root.length + 1).split('/').slice(0, -1)
  let dir = root
  const next = new Set(expanded.value)
  for (const p of parts) {
    dir = `${dir}/${p}`
    next.add(key(dir))
    await load(dir)
  }
  expanded.value = next
  await nextTick()
  document.querySelector('[data-tree-current="true"]')?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })
</script>

<template>
  <div class="h-full overflow-auto py-1 text-[12.5px]" role="tree" :aria-label="tr('Files')">
    <template v-for="r in rows" :key="r.path">
      <p v-if="r.state" class="py-0.5 text-dimmed flex items-center gap-1.5" :style="{ paddingLeft: `${12 + r.depth * 12}px` }"><UIcon v-if="r.state === 'loading'" name="i-lucide-loader" class="size-3 animate-spin" />{{ r.name }}</p>
      <button
        v-else type="button" role="treeitem" :aria-expanded="r.dir ? expanded.has(key(r.path)) : undefined"
        :data-tree-current="!r.dir && current && key(r.path) === key(current) ? 'true' : undefined"
        class="w-full flex items-center gap-1 py-[3px] pr-2 text-left truncate hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]"
        :class="!r.dir && current && key(r.path) === key(current) ? 'bg-[var(--obs-accent-soft)] text-highlighted' : 'text-toned'"
        :style="{ paddingLeft: `${6 + r.depth * 12}px` }" :title="r.path"
        @click="r.dir ? toggle(r.path) : emit('open', r.path)"
      >
        <UIcon v-if="r.dir" name="i-lucide-chevron-right" class="size-3 shrink-0 text-dimmed transition-transform" :class="expanded.has(key(r.path)) ? 'rotate-90' : ''" />
        <span v-else class="w-3 shrink-0" />
        <UIcon :name="r.dir ? (expanded.has(key(r.path)) ? 'i-lucide-folder-open' : 'i-lucide-folder') : 'i-lucide-file'" class="size-3.5 shrink-0" :class="r.dir ? 'text-[var(--obs-accent)]' : 'text-dimmed'" />
        <span class="truncate">{{ r.name }}</span>
      </button>
    </template>
  </div>
</template>
