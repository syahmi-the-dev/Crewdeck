<script setup lang="ts">
import type { ActivityEvent, SessionView } from '#shared/types'

const route = useRoute()
const id = computed(() => String(route.query.id ?? ''))
interface Detail {
  project: { id: string, path: string, name: string, folderName: string, lastActivityAt: number }
  sessions: SessionView[]
  files: { path: string, tool: string, session_id: string, ts: number, edits: number }[]
  totals: { input: number, output: number, cacheRead: number, cacheWrite: number }
  time: { first: number | null, span: number | null, turns: number | null }
  events: ActivityEvent[]
}
const { data, refresh, error } = useFetch<Detail>('/api/projects/detail', { query: { id } })
const live = useLive()
const now = useNow()
watch(() => live.value.lastUpdateAt, debounce(() => refresh(), 2500))
useHead({ title: computed(() => `${data.value ? (data.value.project.name === data.value.project.folderName ? titleCase(data.value.project.name) : data.value.project.name) : 'Project'} · Crewdeck`) })

// Prefer live views for sessions that are on the live board.
const sessions = computed(() => (data.value?.sessions ?? []).map(s => live.value.sessions[s.id] ?? s))
const active = computed(() => sessions.value.filter(s => s.status !== 'ended' && s.status !== 'idle'))
const recent = computed(() => sessions.value.filter(s => s.status === 'ended' || s.status === 'idle'))
const events = computed(() => {
  const liveEvents = live.value.events.filter(e => e.projectId === id.value)
  const seen = new Set(liveEvents.map(e => e.id))
  return [...liveEvents, ...(data.value?.events ?? []).filter(e => !seen.has(e.id))].sort((a, b) => b.ts - a.ts).slice(0, 150)
})
const view = ref<'board' | 'graph'>('board')
const { open } = useInspector()
function relPath(file: string, root: string) {
  const f = file.replace(/\\/g, '/')
  const r = root.replace(/\\/g, '/').replace(/\/$/, '')
  return f.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? f.slice(r.length + 1) : f
}
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[1600px] mx-auto space-y-4">
    <div v-if="error" class="obs-card p-10 text-center text-sm text-muted">Project not found. <NuxtLink to="/projects" class="underline">Back to projects</NuxtLink></div>
    <template v-else-if="data">
      <header class="flex flex-wrap items-start gap-3">
        <div class="min-w-0">
          <NuxtLink to="/projects" class="text-xs text-muted hover:text-highlighted inline-flex items-center gap-1"><UIcon name="i-lucide-arrow-left" class="size-3.5" />Projects</NuxtLink>
          <h1 class="mt-1 obs-page-title">{{ data.project.name === data.project.folderName ? titleCase(data.project.name) : data.project.name }}</h1>
          <p class="text-xs font-mono text-dimmed mt-0.5">{{ data.project.path }}</p>
        </div>
        <div class="ml-auto flex gap-2">
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-copy" @click="copyText(data.project.path, 'Path copied')">Copy path</UButton>
        </div>
      </header>

      <section class="obs-card grid grid-cols-2 md:grid-cols-5 p-1.5 gap-1">
        <MetricTile label="Active now" icon="i-lucide-activity" :value="active.length" hint="not idle or ended" />
        <MetricTile label="Need you" icon="i-lucide-bell-ring" tone="warn" :value="active.filter(s => ['needs_approval','your_turn','failed','unresponsive'].includes(s.status)).length" hint="now" />
        <MetricTile label="Sessions" icon="i-lucide-square-terminal" :value="sessions.length" :hint="data.time.first ? `since ${formatDateTime(data.time.first)}` : ''" />
        <MetricTile label="Turns" icon="i-lucide-check-check" :value="formatNumber(data.time.turns ?? 0)" hint="all time" />
        <MetricTile label="Tokens" icon="i-lucide-coins" :value="formatTokens(data.totals.input + data.totals.output + data.totals.cacheRead + data.totals.cacheWrite)" :hint="`${formatTokens(data.totals.output)} output`" />
      </section>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div class="min-w-0 space-y-6">
          <div class="flex items-center gap-2">
            <h2 class="text-[15px] font-semibold text-highlighted">Active sessions</h2>
            <span class="text-xs text-muted">{{ active.length }}</span>
            <div class="ml-auto flex p-1 rounded-lg bg-[var(--obs-surface)] border obs-border">
              <button v-for="v in (['board','graph'] as const)" :key="v" type="button" class="h-7 px-3 rounded-md text-sm capitalize" :class="view === v ? 'bg-[var(--obs-accent-soft)] text-highlighted font-medium' : 'text-muted'" @click="view = v">{{ v }}</button>
            </div>
          </div>
          <p v-if="!active.length" class="obs-card p-6 text-sm text-muted text-center">Nothing running in this project right now.</p>
          <SessionTree v-else-if="view === 'graph'" :sessions="active" />
          <div v-else class="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            <SessionCard v-for="s in active" :key="s.id" :session="s" :show-project="false" />
          </div>

          <section v-if="recent.length">
            <h2 class="text-[15px] font-semibold text-highlighted mb-2.5">Recent runs</h2>
            <div class="obs-card overflow-hidden">
              <table class="w-full text-sm">
                <thead class="text-xs text-muted text-left"><tr class="border-b obs-border"><th class="px-4 py-2 font-medium">Started</th><th class="px-4 py-2 font-medium">Task</th><th class="px-4 py-2 font-medium">Outcome</th><th class="px-4 py-2 font-medium text-right">Duration</th><th class="px-4 py-2 font-medium text-right">Tokens</th></tr></thead>
                <tbody>
                  <tr v-for="s in recent" :key="s.id" class="border-b obs-border last:border-0 hover:bg-elevated/50 cursor-pointer" @click="open(s.id)">
                    <td class="px-4 py-2 text-xs text-muted whitespace-nowrap tnum">{{ formatDateTime(s.startedAt) }}</td>
                    <td class="px-4 py-2 max-w-[420px]"><span class="line-clamp-1 text-highlighted">{{ s.title || s.lastPrompt || s.currentTask || '—' }}</span></td>
                    <td class="px-4 py-2"><StatusPill :status="s.status" size="xs" /></td>
                    <td class="px-4 py-2 text-right tnum text-xs">{{ formatDuration((s.endedAt ?? s.lastEventAt) - s.startedAt) }}</td>
                    <td class="px-4 py-2 text-right tnum text-xs">{{ formatTokens(s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 class="text-[15px] font-semibold text-highlighted mb-2.5">Files changed <span class="text-xs text-muted font-normal">{{ data.files.length }}</span></h2>
            <div class="obs-card">
              <ul v-if="data.files.length" class="divide-y divide-[var(--obs-border)] max-h-[360px] overflow-y-auto">
                <li v-for="f in data.files" :key="f.path" class="flex items-center gap-3 px-4 py-2 text-sm">
                  <UIcon :name="f.tool === 'Write' ? 'i-lucide-file-plus' : 'i-lucide-file-pen'" class="size-4 text-muted shrink-0" />
                  <span class="font-mono text-xs text-highlighted truncate flex-1" :title="f.path">{{ relPath(f.path, data.project.path) }}</span>
                  <button type="button" class="font-mono text-[11px] text-dimmed hover:underline" @click="open(f.session_id)">#{{ shortId(f.session_id) }}</button>
                  <span class="text-[11px] text-dimmed tnum w-20 text-right">{{ formatAgo(f.ts, now) }}</span>
                </li>
              </ul>
              <p v-else class="p-6 text-center text-sm text-muted">No file changes recorded.</p>
            </div>
          </section>
        </div>
        <ActivityFeed :events="events" title="Project activity" :show-project="false" class="xl:sticky xl:top-6 xl:max-h-[calc(100vh-48px)]" />
      </div>
    </template>
    <div v-else class="space-y-3"><USkeleton class="h-20" /><USkeleton class="h-64" /></div>
  </div>
</template>
