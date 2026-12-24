<script setup lang="ts">
import type { SessionView } from '#shared/types'
import { totalTokens } from '#shared/types'

useHead({ title: `${tr('History')} · Crewdeck` })
const route = useRoute()
const router = useRouter()
const { open } = useInspector()

// The search box is the navbar's: it writes ?q= on this page.
const search = computed({ get: () => (typeof route.query.q === 'string' ? route.query.q : ''), set: (v: string) => { router.replace({ query: { ...route.query, q: v || undefined } }) } })
const status = ref<string>('all')
const project = ref<string>('all')
const range = ref<string>('7')
const page = ref(0)
const PAGE = 40

const { data: projects } = useFetch<{ id: string, name: string }[]>('/api/projects')
const projectOptions = computed(() => [{ value: 'all', label: tr('All projects') }, ...(projects.value ?? []).map(p => ({ value: p.id, label: titleCase(p.name) }))])
const statusOptions = [{ value: 'all', label: tr('Any outcome') }, ...STATUS_ORDER.map(s => ({ value: s, label: SESSION_STATUS[s].label }))]
const rangeOptions = [{ value: '1', label: tr('Today') }, { value: '7', label: tr('Last 7 days') }, { value: '30', label: tr('Last 30 days') }, { value: 'all', label: tr('All time') }]

const query = computed(() => ({
  q: search.value || undefined,
  status: status.value === 'all' ? undefined : status.value,
  project: project.value === 'all' ? undefined : project.value,
  from: range.value === 'all' ? undefined : (range.value === '1' ? startOfToday() : Date.now() - Number(range.value) * 86_400_000),
  limit: PAGE,
  offset: page.value * PAGE
}))
watch([search, status, project, range], () => { page.value = 0 })
const debounced = ref(query.value)
watch(query, debounce((v: typeof query.value) => { debounced.value = v }, 250))
const { data, status: loading } = useFetch<{ total: number, items: SessionView[], matches?: Record<string, { role: string, ts: number, text: string }> }>('/api/sessions', { query: debounced })
// A hit in the conversation: the message cut around it, the searched words marked.
function parts(text: string): { t: string, hit: boolean }[] {
  const term = debounced.value.q?.trim()
  if (!term) return [{ t: text, hit: false }]
  const out: { t: string, hit: boolean }[] = []
  const low = text.toLowerCase()
  const k = term.toLowerCase()
  let i = 0
  for (let at = low.indexOf(k); at >= 0; at = low.indexOf(k, i)) {
    if (at > i) out.push({ t: text.slice(i, at), hit: false })
    out.push({ t: text.slice(at, at + k.length), hit: true })
    i = at + k.length
  }
  if (i < text.length) out.push({ t: text.slice(i), hit: false })
  return out
}
const filtersActive = computed(() => !!search.value || status.value !== 'all' || project.value !== 'all' || range.value !== '7')
function reset() { search.value = ''; status.value = 'all'; project.value = 'all'; range.value = '7' }
const popoverFilters = computed(() => Number(status.value !== 'all') + Number(project.value !== 'all'))
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[1200px] mx-auto space-y-4">
    <header class="flex flex-wrap items-center gap-2 min-h-8">
      <h1 class="obs-page-title">{{ tr('History') }}</h1>
      <span class="text-xs text-muted tnum">{{ tr('{n} sessions', { n: formatNumber(data?.total ?? 0) }) }}</span>
      <span v-if="search" class="text-xs text-muted">{{ tr('matching “{search}”', { search }) }}</span>
      <div class="ml-auto flex flex-wrap items-center gap-2">
        <UButton v-if="filtersActive" size="xs" color="neutral" variant="ghost" icon="i-lucide-filter-x" @click="reset">{{ tr('Reset') }}</UButton>
        <USelect v-model="range" :items="rangeOptions" size="sm" class="w-36" :aria-label="tr('Date range')" />
        <UPopover :content="{ align: 'end' }">
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-list-filter">
            {{ tr('Filter') }}<span v-if="popoverFilters" class="ml-0.5 min-w-4 h-4 px-1 rounded-sm bg-elevated text-[11px] leading-4 tnum">{{ popoverFilters }}</span>
          </UButton>
          <template #content>
            <div class="w-72 p-3 space-y-3 text-[13px]">
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Project') }}
                <USelect v-model="project" :items="projectOptions" size="sm" class="w-44" />
              </label>
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Status') }}
                <USelect v-model="status" :items="statusOptions" size="sm" class="w-44" />
              </label>
            </div>
          </template>
        </UPopover>
      </div>
    </header>

    <div class="obs-card overflow-x-auto">
      <table class="obs-table min-w-[920px]">
        <thead>
          <tr><th>{{ tr('Started') }}</th><th>{{ tr('Project') }}</th><th>{{ tr('Task') }}</th><th>{{ tr('Status') }}</th><th class="!text-right">{{ tr('Duration') }}</th><th class="!text-right">{{ tr('Tokens') }}</th><th class="!text-right">{{ tr('Tools') }}</th><th>{{ tr('Model') }}</th></tr>
        </thead>
        <tbody :class="loading === 'pending' ? 'opacity-60' : ''">
          <tr v-for="s in data?.items ?? []" :key="s.id" tabindex="0" class="hover:bg-elevated/50 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]" @click="open(s.id)" @keydown.enter="open(s.id)">
            <td class="text-xs text-muted whitespace-nowrap tnum">{{ formatDateTime(s.startedAt) }}</td>
            <td class="font-medium text-highlighted whitespace-nowrap">{{ titleCase(s.projectName) }}</td>
            <td class="max-w-[380px]">
              <span class="line-clamp-1" :title="s.lastPrompt ?? ''">{{ s.title || s.lastPrompt || s.currentTask || '—' }}</span>
              <span v-if="s.failureReason" class="block text-xs text-red-700 dark:text-red-400 line-clamp-1">{{ formatFailureReason(s.failureReason) }}</span>
              <span v-if="data?.matches?.[s.id]" class="mt-0.5 flex items-start gap-1.5 text-xs text-muted" :title="`${data.matches[s.id]!.role === 'user' ? tr('You') : 'Claude'} · ${formatDateTime(data.matches[s.id]!.ts)}`">
                <UIcon :name="data.matches[s.id]!.role === 'user' ? 'i-lucide-user' : 'i-lucide-bot'" class="size-3.5 mt-px shrink-0" />
                <span class="line-clamp-2 break-words"><template v-for="(p, i) in parts(data.matches[s.id]!.text)" :key="i"><mark v-if="p.hit" class="rounded-sm bg-[var(--obs-accent-soft)] text-highlighted">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span>
              </span>
            </td>
            <td class="whitespace-nowrap">
              <span class="inline-flex items-center gap-1.5 text-xs" :class="SESSION_STATUS[s.status].text"><span class="obs-dot" :class="SESSION_STATUS[s.status].dot" aria-hidden="true" />{{ SESSION_STATUS[s.status].label }}</span>
            </td>
            <td class="text-right tnum text-xs whitespace-nowrap">{{ formatDuration((s.endedAt ?? s.lastEventAt) - s.startedAt) }}</td>
            <td class="text-right tnum text-xs">{{ formatTokens(totalTokens(s.tokens)) }}</td>
            <td class="text-right tnum text-xs whitespace-nowrap">{{ s.toolCalls }}<span v-if="s.toolFailures" class="text-red-700 dark:text-red-400"> · {{ tr('{n} failed', { n: s.toolFailures }) }}</span></td>
            <td class="text-xs whitespace-nowrap">
              <span v-if="sessionModelEffort(s)" class="rounded-md border obs-border bg-elevated px-1.5 py-0.5 text-[11px] text-toned">{{ sessionModelEffort(s) }}</span>
              <span v-else class="text-muted">—</span>
            </td>
          </tr>
          <tr v-if="data && !data.items.length"><td colspan="8" class="!py-10 text-center text-muted">{{ tr('No sessions match these filters.') }}</td></tr>
        </tbody>
      </table>
    </div>

    <div v-if="data && data.total > PAGE" class="flex items-center justify-end gap-2 text-xs">
      <span class="text-muted tnum">{{ tr('{from}–{to} of {total}', { from: page * PAGE + 1, to: Math.min((page + 1) * PAGE, data.total), total: data.total }) }}</span>
      <UButton color="neutral" variant="outline" size="xs" icon="i-lucide-chevron-left" :disabled="page === 0" :aria-label="tr('Previous page')" @click="page--" />
      <UButton color="neutral" variant="outline" size="xs" icon="i-lucide-chevron-right" :disabled="(page + 1) * PAGE >= data.total" :aria-label="tr('Next page')" @click="page++" />
    </div>
  </div>
</template>
