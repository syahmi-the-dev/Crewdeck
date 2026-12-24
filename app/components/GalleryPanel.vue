<script setup lang="ts">
// The gallery (left panel, opened from the navbar): files Claude wrote or edited that can be shown rendered (HTML
// mockups, SVG, images, video, Markdown, PDF, 3D models) or opened in their app (Word, Excel, PowerPoint, Blender). Newest first, for the
// active session, its project or everything. A grid of thumbnails; a picked file opens large with the list beside it.
// Built like the code panel (same place, width kept in this browser); opening one of the two closes the other.
import type { GalleryGroup, GalleryItem } from '#shared/types'

const gallery = useGalleryPanel()
const codePanel = useCodePanel()
const live = useLive()
const active = useActiveSession()
const { open: openSession } = useInspector()
const toast = useToast()
const now = useNow()

watch(() => gallery.state.value.open, (o) => { if (o) { codePanel.close(); load() } })
watch(() => codePanel.state.value.open, (o) => { if (o) gallery.close() })

type Scope = 'session' | 'project' | 'all'
const scope = ref<Scope>('project')
const group = ref<GalleryGroup | 'all'>('all')
const activeSession = computed(() => (active.value ? live.value.sessions[active.value] : null) ?? null)
const items = ref<GalleryItem[]>([])
const loading = ref(false)
const error = ref('')
const selected = ref<GalleryItem | null>(null)
const rev = ref(0)
let seq = 0

async function load() {
  const mine = ++seq
  loading.value = true
  error.value = ''
  const s = activeSession.value
  const query: Record<string, string> = {}
  if (scope.value === 'session' && s) query.session = s.id
  if (scope.value === 'project' && s) query.project = s.projectId
  if (group.value !== 'all') query.group = group.value
  try {
    const r = await $fetch<GalleryItem[]>('/api/gallery', { query })
    if (mine !== seq) return
    items.value = r
    rev.value++
    // Keep the open file when it is still listed (fresh preview URL).
    if (selected.value) selected.value = r.find(i => i.path === selected.value!.path) ?? null
  } catch (e: any) {
    if (mine === seq) error.value = e?.data?.statusMessage || e?.message || tr('Could not load the gallery')
  } finally {
    if (mine === seq) loading.value = false
  }
}
watch([scope, group, () => activeSession.value?.id], () => { if (gallery.state.value.open) load() })

const scopeLabel = computed(() => {
  const s = activeSession.value
  if (scope.value === 'all' || !s) return tr('All projects')
  return scope.value === 'session' ? (s.title || tr('This session')) : s.projectName
})
const SCOPES: { value: Scope, label: string }[] = [{ value: 'session', label: tr('Session') }, { value: 'project', label: tr('Project') }, { value: 'all', label: tr('All') }]
const GROUPS: { value: GalleryGroup | 'all', label: string }[] = [{ value: 'all', label: tr('All') }, { value: 'design', label: tr('Designs') }, { value: 'image', label: tr('Images') }, { value: 'model', label: '3D' }, { value: 'doc', label: tr('Docs') }]

const ICON: Record<string, string> = { html: 'i-lucide-layout-template', svg: 'i-lucide-pen-tool', image: 'i-lucide-image', video: 'i-lucide-film', md: 'i-lucide-file-text', pdf: 'i-lucide-file-text', office: 'i-lucide-file-spreadsheet', model: 'i-lucide-box', scene: 'i-lucide-box' }
const size = (n: number | null) => n === null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`

async function openInApp(i: GalleryItem, reveal = false) {
  try {
    await $fetch('/api/gallery/open', { method: 'POST', body: { path: i.path, reveal } })
  } catch (e: any) {
    toast.add({ title: reveal ? tr('Not shown in {app}', { app: fileManager }) : tr('Not opened'), description: e?.data?.statusMessage || e?.message, color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
function pick(i: GalleryItem) {
  if (!i.exists) return
  if (i.kind === 'office' || i.kind === 'scene') { openInApp(i); return }
  selected.value = i
}
// Markdown is drawn here from its text (like the code panel), not as a page.
const mdText = ref('')
watch([selected, rev], async ([i]) => {
  mdText.value = ''
  if (i?.kind !== 'md') return
  try { mdText.value = (await $fetch<{ content: string }>('/api/code/file', { query: { path: i.path } })).content } catch (e: any) { mdText.value = `*${e?.data?.statusMessage || tr('Could not read this file')}*` }
})
function showCode(i: GalleryItem) {
  codePanel.open(i.path, live.value.sessions[i.sessionId]?.projectPath ?? null)
}

// Width: dragged by the right edge, kept in this browser (like the code panel).
const MIN_W = 420
const width = ref(960)
function setWidth(px: number) {
  width.value = Math.round(Math.min(window.innerWidth - 80, Math.max(MIN_W, px)))
  localStorage.setItem('obs-gallery-width', String(width.value))
}
onMounted(() => { width.value = Math.max(MIN_W, Math.min(window.innerWidth - 80, Number(localStorage.getItem('obs-gallery-width')) || 960)) })
function drag(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const move = (m: PointerEvent) => setWidth(m.clientX)
  el.setPointerCapture(e.pointerId)
  el.addEventListener('pointermove', move)
  el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
}
</script>

<template>
  <Teleport to="body">
    <aside
      v-show="gallery.state.value.open"
      data-code-panel
      tabindex="-1"
      class="fixed left-0 inset-y-0 z-[45] flex flex-col outline-none border-r obs-border bg-[var(--obs-surface)] shadow-xl max-w-[100vw]"
      :style="{ width: `${width}px` }"
      :aria-label="tr('Gallery')"
    >
      <header class="h-10 shrink-0 flex items-center gap-2 pl-2.5 pr-1 border-b obs-border">
        <UIcon name="i-lucide-images" class="size-4 shrink-0 text-dimmed" />
        <template v-if="selected">
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-layout-grid" :title="tr('Back to the grid')" :aria-label="tr('Back to the grid')" @click="selected = null" />
          <span class="min-w-0 truncate font-mono text-[12.5px] text-highlighted" :title="selected.path">{{ selected.name }}</span>
        </template>
        <template v-else>
          <span class="text-[13px] font-semibold text-highlighted">{{ tr('Gallery') }}</span>
          <span class="min-w-0 truncate text-xs text-muted">{{ scopeLabel }}</span>
        </template>
        <div class="ml-auto flex items-center gap-0.5 shrink-0">
          <template v-if="selected">
            <UButton v-if="selected.url && selected.kind !== 'md' && selected.kind !== 'model'" size="xs" color="neutral" variant="ghost" icon="i-lucide-external-link" :to="selected.url" target="_blank" external :title="tr('Open in a new tab')" :aria-label="tr('Open in a new tab')" />
            <UButton v-if="!['image', 'video', 'model'].includes(selected.kind)" size="xs" color="neutral" variant="ghost" icon="i-lucide-code" :label="tr('Show code')" :title="tr('Open in the code panel')" @click="showCode(selected)" />
            <UButton v-if="selected.kind === 'pdf' || selected.kind === 'model'" size="xs" color="neutral" variant="ghost" icon="i-lucide-app-window" :title="tr('Open in its app')" :aria-label="tr('Open in its app')" @click="openInApp(selected)" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-folder-search" :title="tr('Show in {app}', { app: fileManager })" :aria-label="tr('Show in {app}', { app: fileManager })" @click="openInApp(selected, true)" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-message-square" :title="tr('Open the session that made it')" :aria-label="tr('Open the session that made it')" @click="openSession(selected.sessionId)" />
          </template>
          <template v-else>
            <div class="obs-seg obs-seg-sm" role="radiogroup" :aria-label="tr('Which files')">
              <button v-for="o in SCOPES" :key="o.value" type="button" role="radio" :aria-checked="scope === o.value" class="disabled:opacity-50" :disabled="o.value !== 'all' && !activeSession" :title="o.value !== 'all' && !activeSession ? tr('Open a session first') : undefined" @click="scope = o.value">{{ o.label }}</button>
            </div>
            <div class="obs-seg obs-seg-sm" role="radiogroup" :aria-label="tr('Kind')">
              <button v-for="o in GROUPS" :key="o.value" type="button" role="radio" :aria-checked="group === o.value" @click="group = o.value">{{ o.label }}</button>
            </div>
          </template>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-cw" :loading="loading" :title="tr('Reload')" :aria-label="tr('Reload')" @click="load" />
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :title="tr('Close')" :aria-label="tr('Close the gallery')" @click="gallery.close()" />
        </div>
      </header>

      <div class="flex-1 min-h-0 flex">
        <!-- Picked: the list beside the large preview. Otherwise: the grid fills the panel. -->
        <div class="min-h-0 overflow-y-auto" :class="selected ? 'w-56 shrink-0 border-r obs-border obs-surface-2 p-2' : 'flex-1 p-3'">
          <p v-if="loading && !items.length" class="p-6 text-center text-sm text-muted inline-flex w-full justify-center items-center gap-2"><UIcon name="i-lucide-loader" class="size-4 animate-spin" />{{ tr('Looking for files…') }}</p>
          <p v-else-if="error" class="p-6 text-center text-sm text-error">{{ error }}</p>
          <p v-else-if="!items.length" class="p-6 text-center text-sm text-muted">{{ scope === 'all' || !activeSession ? tr('No designs, images, 3D models or documents written by Claude yet.') : scope === 'session' ? tr('No designs, images, 3D models or documents written by Claude in this session.') : tr('No designs, images, 3D models or documents written by Claude in this project.') }}<br><span class="text-xs text-dimmed">{{ tr('A script\'s files show when its command or output names them, in a git project, or in a folder your message names.') }}</span></p>
          <ul class="grid gap-2.5" :class="selected ? 'grid-cols-1' : 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]'">
            <li v-for="i in items" :key="i.path">
              <button
                type="button" class="group w-full text-left rounded-md border obs-border overflow-hidden bg-[var(--obs-surface)] hover:border-[var(--obs-accent)] disabled:opacity-50 disabled:cursor-not-allowed"
                :class="selected?.path === i.path ? 'ring-2 ring-[var(--obs-accent)]' : ''" :disabled="!i.exists" :title="i.exists ? i.path : tr('{path} (deleted or moved)', { path: i.path })" @click="pick(i)"
              >
                <div class="aspect-[16/10] border-b obs-border bg-elevated">
                  <FilePreview v-if="i.url && i.exists && i.kind !== 'md'" :url="i.url" :kind="i.kind" :name="i.name" :rev="rev" thumb />
                  <div v-else class="w-full h-full grid place-items-center text-dimmed"><UIcon :name="i.exists ? ICON[i.kind]! : 'i-lucide-file-x'" class="size-8" /></div>
                </div>
                <div class="px-2 py-1.5 min-w-0">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <UIcon :name="ICON[i.kind]!" class="size-3.5 shrink-0 text-dimmed" />
                    <span class="truncate text-[12.5px] font-medium text-highlighted">{{ i.name }}</span>
                  </div>
                  <div class="mt-0.5 truncate text-[11px] text-dimmed tnum">
                    {{ i.exists ? size(i.size) : tr('gone') }} · {{ formatAgo(i.ts, now) }}<template v-if="scope === 'all'"> · {{ i.projectName }}</template>
                  </div>
                  <div v-if="!selected && i.sessionTitle" class="truncate text-[11px] text-dimmed">{{ i.sessionTitle }}</div>
                </div>
              </button>
            </li>
          </ul>
        </div>
        <div v-if="selected" class="flex-1 min-w-0 min-h-0 relative">
          <div v-if="selected.kind === 'md'" class="absolute inset-0 overflow-y-auto px-6 py-5 text-sm">
            <Markdown :text="mdText" />
          </div>
          <FilePreview v-else-if="selected.url" :key="selected.path" :url="selected.url" :kind="selected.kind" :name="selected.name" :rev="rev" />
        </div>
      </div>

      <div
        role="separator" aria-orientation="vertical" :aria-label="tr('Resize the gallery')" :aria-valuenow="width" tabindex="0" :title="tr('Drag to resize')"
        class="absolute inset-y-0 -right-1 w-2 cursor-col-resize touch-none select-none outline-none hover:bg-[var(--obs-accent)]/40 focus-visible:bg-[var(--obs-accent)]/60"
        @pointerdown="drag" @mousedown.prevent
        @keydown.left.prevent="setWidth(width - 40)" @keydown.right.prevent="setWidth(width + 40)"
      />
    </aside>
  </Teleport>
</template>
