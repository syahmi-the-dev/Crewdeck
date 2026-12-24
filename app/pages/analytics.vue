<script setup lang="ts">
import type { ObserverSettings } from '#shared/types'

useHead({ title: `${tr('Analytics')} · Crewdeck` })

interface Tok { input: number, output: number, cacheRead: number, cacheWrite: number }
interface Analytics {
  days: number
  byDay: (Tok & { day: number, turns: number, failures: number, approvalWaitMs: number, approvals: number })[]
  byProject: (Tok & { id: string, name: string })[]
  byWeek: { weeks: number[], projects: { id: string | null, name: string, total: number, weeks: number[] }[] }
  topSessions: { id: string, title: string | null, lastPrompt: string | null, project: string | null, projectId: string, startedAt: number, tokens: number, models: (Tok & { model: string, cacheWrite1h: number })[] }[]
  byModel: (Tok & { model: string, cacheWrite1h: number })[]
  byAgentType: { type: string, tokens: number, agents: number }[]
  tools: { name: string, calls: number, failed: number, avgMs: number | null, maxMs: number | null }[]
  waitingMs: number
  settings: ObserverSettings
}

const days = ref(14)
const { data, refresh, status } = useFetch<Analytics>('/api/analytics', { query: { days, tzOffset: new Date().getTimezoneOffset() } })
const tableView = ref(false)
const metric = ref<'tokens' | 'turns'>('tokens')
const dim = ref<'project' | 'model' | 'agent'>('project')
const ranges = [7, 14, 30, 90]

const sum = (t: Tok) => t.input + t.output + t.cacheRead + t.cacheWrite
const dayLabel = (ts: number) => new Date(ts).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })

const totals = computed(() => {
  const d = data.value
  if (!d) return null
  const t = d.byDay.reduce((a, r) => ({ input: a.input + r.input, output: a.output + r.output, cacheRead: a.cacheRead + r.cacheRead, cacheWrite: a.cacheWrite + r.cacheWrite, turns: a.turns + r.turns, failures: a.failures + r.failures, wait: a.wait + r.approvalWaitMs, approvals: a.approvals + r.approvals }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0, failures: 0, wait: 0, approvals: 0 })
  return t
})

const tokensByDay = computed(() => (data.value?.byDay ?? []).map(r => ({
  key: String(r.day), label: dayLabel(r.day), value: sum(r),
  detail: [tr('Input {n}', { n: formatTokens(r.input) }), tr('Output {n}', { n: formatTokens(r.output) }), tr('Cache read {n}', { n: formatTokens(r.cacheRead) }), tr('Cache write {n}', { n: formatTokens(r.cacheWrite) })]
})))
const turnsByDay = computed(() => (data.value?.byDay ?? []).map(r => ({
  key: String(r.day), label: dayLabel(r.day), value: r.turns, detail: r.failures ? [tr('{n} failed', { n: r.failures })] : []
})))
const byProject = computed(() => (data.value?.byProject ?? []).map(r => ({ key: r.id, label: r.name || r.id, value: sum(r), detail: [tr('Output {n}', { n: formatTokens(r.output) }), tr('Cache read {n}', { n: formatTokens(r.cacheRead) })] })))
const byModel = computed(() => (data.value?.byModel ?? []).map(r => ({ key: r.model, label: modelLabel(r.model) ?? r.model, value: sum(r), detail: [tr('Output {n}', { n: formatTokens(r.output) })] })))

function estimate(model: string, t: Tok & { cacheWrite1h: number }, s: ObserverSettings) {
  const fam = Object.keys(s.pricing).find(k => model.toLowerCase().includes(k))
  if (!fam) return null
  const p = s.pricing[fam]!
  const w1h = Math.min(t.cacheWrite1h ?? 0, t.cacheWrite)
  return (t.input * p.input + (t.cacheWrite - w1h) * p.cacheWrite5m + w1h * p.cacheWrite1h + t.cacheRead * p.cacheRead + t.output * p.output) / 1_000_000
}
const costRows = computed(() => {
  const d = data.value
  if (!d?.settings.showCost) return []
  return d.byModel.map(m => ({ model: modelLabel(m.model) ?? m.model, usd: estimate(m.model, m, d.settings) }))
})
const FAMILIES = ['Opus', 'Sonnet', 'Haiku', 'Fable']
const familyOf = (model: string) => FAMILIES.find(f => model.toLowerCase().includes(f.toLowerCase())) ?? tr('Other')
const families = computed(() => {
  const d = data.value
  if (!d) return []
  const m = new Map<string, { tokens: number, usd: number | null }>()
  for (const r of d.byModel) {
    const f = familyOf(r.model)
    const e = m.get(f) ?? { tokens: 0, usd: 0 }
    e.tokens += sum(r)
    const c = d.settings.showCost ? estimate(r.model, r, d.settings) : null
    e.usd = e.usd == null || c == null ? null : e.usd + c
    m.set(f, e)
  }
  const all = [...m.entries()].map(([name, e]) => ({ name, ...e })).sort((a, b) => b.tokens - a.tokens)
  const total = all.reduce((a, e) => a + e.tokens, 0) || 1
  return all.map(e => ({ ...e, share: e.tokens / total }))
})
const weekLabel = (ts: number) => new Date(ts).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })
const weekTotals = computed(() => (data.value?.byWeek.weeks ?? []).map((_, i) => (data.value?.byWeek.projects ?? []).reduce((a, p) => a + (p.weeks[i] ?? 0), 0)))
const usdText = (v: number | null) => (v == null ? tr('no price') : '\u2248 $' + v.toFixed(2))
const sessionRows = computed(() => (data.value?.topSessions ?? []).map((t) => {
  const d = data.value!
  const main = t.models[0]?.model
  let usd: number | null = null
  if (d.settings.showCost) {
    const parts = t.models.map(m => estimate(m.model, m, d.settings))
    usd = parts.some(x => x == null) ? null : parts.reduce((a: number, x) => a + (x ?? 0), 0)
  }
  return { ...t, label: t.title || t.lastPrompt || t.id.slice(0, 8), model: main ? (modelLabel(main) ?? main) : '-', usd }
}))
const byAgent = computed(() => (data.value?.byAgentType ?? []).map(r => ({ key: r.type, label: r.type, value: r.tokens, detail: [trn(r.agents, '{n} agent', '{n} agents')] })))

const chart = computed(() => metric.value === 'tokens'
  ? { rows: tokensByDay.value, fmt: formatTokens, label: tr('Tokens per day'), integer: false }
  : { rows: turnsByDay.value, fmt: formatNumber, label: tr('Turns completed per day'), integer: true })

// Breakdown: the largest few as bars, the long tail folded away.
const TOP = 6
const breakdownAll = ref(false)
watch(dim, () => { breakdownAll.value = false })
const breakdown = computed(() => {
  const d = dim.value === 'project' ? byProject.value : dim.value === 'model' ? byModel.value : byAgent.value
  const note = dim.value === 'project' ? '' : dim.value === 'model' ? tr('Main sessions and subagents together') : tr('Main sessions vs subagents')
  return { rows: breakdownAll.value ? d : d.slice(0, TOP), more: Math.max(0, d.length - TOP), note }
})

type ToolSort = 'calls' | 'failure' | 'avg' | 'max'
const toolSort = ref<ToolSort>('calls')
const toolSortItems = [{ value: 'calls', label: tr('Calls') }, { value: 'failure', label: tr('Failure rate') }, { value: 'avg', label: tr('Avg duration') }, { value: 'max', label: tr('Longest') }]
const toolsAll = ref(false)
const TOOLS_TOP = 8
const toolsSorted = computed(() => {
  const list = [...(data.value?.tools ?? [])]
  const by: Record<ToolSort, (t: Analytics['tools'][number]) => number> = { calls: t => t.calls, failure: t => t.failed / t.calls, avg: t => t.avgMs ?? -1, max: t => t.maxMs ?? -1 }
  return list.sort((a, b) => by[toolSort.value](b) - by[toolSort.value](a))
})
const toolRows = computed(() => (toolsAll.value ? toolsSorted.value : toolsSorted.value.slice(0, TOOLS_TOP)))
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[1200px] mx-auto space-y-4">
    <header class="flex flex-wrap items-center gap-2 min-h-8">
      <h1 class="obs-page-title">{{ tr('Analytics') }}</h1>
      <div class="ml-auto obs-seg" role="radiogroup" :aria-label="tr('Time range')">
        <button v-for="d in ranges" :key="d" type="button" role="radio" :aria-checked="days === d" class="cursor-pointer" @click="days = d">{{ tr('{n}d', { n: d }) }}</button>
      </div>
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="status === 'pending'" :aria-label="tr('Refresh')" :title="tr('Refresh')" @click="refresh()" />
    </header>

    <!-- Totals for the range: one strip, hairline dividers -->
    <section v-if="totals" class="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-[4px] border obs-border bg-[var(--obs-border)] overflow-hidden" :aria-label="tr('Totals, last {n} days', { n: days })">
      <div v-for="k in [
        { label: tr('Tokens'), value: formatTokens(totals.input + totals.output + totals.cacheRead + totals.cacheWrite), hint: tr('{output} output · {cache} cache read', { output: formatTokens(totals.output), cache: formatTokens(totals.cacheRead) }) },
        { label: tr('Turns completed'), value: formatNumber(totals.turns), hint: tr('{n} failed on API errors', { n: totals.failures }) },
        { label: tr('Approvals'), value: String(totals.approvals), hint: totals.approvals ? tr('avg wait {time}', { time: formatDuration(totals.wait / totals.approvals) }) : tr('none answered') },
        { label: tr('Agents waited for you'), value: formatDuration(data?.waitingMs ?? 0), hint: tr('approvals + your turns') }
      ]" :key="k.label" class="bg-[var(--obs-surface)] px-4 py-3.5 min-w-0">
        <div class="text-xs text-muted truncate">{{ k.label }}</div>
        <div class="mt-0.5 text-2xl leading-tight font-semibold tracking-tight text-highlighted tnum">{{ k.value }}</div>
        <div class="mt-0.5 text-xs text-dimmed truncate">{{ k.hint }}</div>
      </div>
    </section>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-stretch">
      <!-- One chart, switch the measure -->
      <section class="obs-card min-w-0 flex flex-col">
        <div class="obs-panel-head">
          <h2 class="obs-panel-title">{{ tr('Per day') }}</h2>
          <div class="ml-auto obs-seg obs-seg-sm" role="radiogroup" :aria-label="tr('Measure')">
            <button type="button" role="radio" :aria-checked="metric === 'tokens'" class="cursor-pointer" @click="metric = 'tokens'">{{ tr('Tokens') }}</button>
            <button type="button" role="radio" :aria-checked="metric === 'turns'" class="cursor-pointer" @click="metric = 'turns'">{{ tr('Turns') }}</button>
          </div>
          <UButton size="xs" color="neutral" variant="outline" :icon="tableView ? 'i-lucide-chart-column' : 'i-lucide-table'" :aria-label="tableView ? tr('Show as chart') : tr('Show as table')" :title="tableView ? tr('Show as chart') : tr('Show as table')" @click="tableView = !tableView" />
        </div>
        <div class="p-3">
          <BarChart v-if="!tableView" :data="chart.rows" :format="chart.fmt" :aria-label="chart.label" :integer="chart.integer" :height="236" />
          <div v-else class="h-[236px] overflow-y-auto">
            <table class="obs-table"><tbody>
              <tr v-for="r in [...chart.rows].reverse()" :key="r.key"><td class="text-muted">{{ r.label }}</td><td class="text-right tnum text-highlighted">{{ formatNumber(r.value) }}</td></tr>
            </tbody></table>
          </div>
        </div>
      </section>

      <!-- One breakdown, switch the dimension -->
      <section class="obs-card min-w-0 flex flex-col">
        <div class="obs-panel-head">
          <h2 class="obs-panel-title">{{ tr('Tokens by') }}</h2>
          <div class="ml-auto obs-seg obs-seg-sm" role="radiogroup" :aria-label="tr('Break down by')">
            <button type="button" role="radio" :aria-checked="dim === 'project'" class="cursor-pointer" @click="dim = 'project'">{{ tr('Project') }}</button>
            <button type="button" role="radio" :aria-checked="dim === 'model'" class="cursor-pointer" @click="dim = 'model'">{{ tr('Model') }}</button>
            <button type="button" role="radio" :aria-checked="dim === 'agent'" class="cursor-pointer" @click="dim = 'agent'">{{ tr('Agent type') }}</button>
          </div>
        </div>
        <ul v-if="breakdown.rows.length" class="flex-1 px-3 py-3.5 space-y-3">
          <li v-for="r in breakdown.rows" :key="r.key" class="space-y-1" :title="r.detail?.join(' · ')">
            <div class="flex items-baseline gap-2 text-[13px] min-w-0">
              <span class="truncate text-highlighted">{{ r.label }}</span>
              <span v-if="dim === 'agent'" class="shrink-0 text-xs text-dimmed">{{ r.detail?.[0] }}</span>
              <span class="ml-auto shrink-0 tnum">{{ formatTokens(r.value) }}</span>
            </div>
            <div class="h-1.5 rounded-[2px] bg-[var(--viz-grid)]"><div class="h-full min-w-0.5 rounded-[2px] bg-[var(--viz-series-1)]" :style="{ width: `${(r.value / (breakdown.rows[0]?.value || 1)) * 100}%` }" /></div>
          </li>
        </ul>
        <p v-else class="flex-1 text-sm text-muted py-8 text-center">{{ tr('No usage recorded yet.') }}</p>
        <div v-if="dim === 'model' && costRows.length" class="mx-3 mb-3 rounded-md border obs-border p-2.5 text-xs">
          <div class="font-medium text-highlighted">{{ tr('API-equivalent estimate') }}</div>
          <div v-for="r in costRows" :key="r.model" class="flex justify-between mt-1 tnum text-muted"><span>{{ r.model }}</span><span>{{ r.usd == null ? tr('no price set') : `≈ $${r.usd.toFixed(2)}` }}</span></div>
          <p class="mt-1.5 text-dimmed">{{ tr('At API list prices (Settings). Not what a subscription plan charges.') }}</p>
        </div>
        <button v-if="breakdown.more" type="button" class="h-[38px] px-3 border-t obs-border text-left text-xs text-muted hover:text-highlighted inline-flex items-center gap-1.5 cursor-pointer" :aria-expanded="breakdownAll" @click="breakdownAll = !breakdownAll">
          <UIcon :name="breakdownAll ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3.5" />{{ breakdownAll ? tr('Show fewer') : tr('Show {n} more', { n: breakdown.more }) }}
        </button>
        <p v-else-if="breakdown.note" class="px-3 py-2.5 border-t obs-border text-xs text-dimmed">{{ breakdown.note }}</p>
      </section>
    </div>

    <section class="obs-card overflow-hidden">
      <div class="obs-panel-head">
        <h2 class="obs-panel-title">{{ tr('Tokens per project per week') }}</h2>
        <span class="text-xs text-muted">{{ tr('weeks start Monday; partial weeks count only days in range') }}</span>
      </div>
      <div v-if="data?.byWeek.projects.length" class="overflow-x-auto">
        <table class="obs-table min-w-[560px]">
          <thead><tr><th>{{ tr('Project') }}</th><th v-for="w in data.byWeek.weeks" :key="w" class="!text-right whitespace-nowrap">{{ weekLabel(w) }}</th><th class="!text-right">{{ tr('Total') }}</th></tr></thead>
          <tbody>
            <tr v-for="p in data.byWeek.projects" :key="p.id ?? 'other'">
              <td class="font-medium text-highlighted max-w-[220px] truncate">{{ p.name }}</td>
              <td v-for="(v, i) in p.weeks" :key="i" class="text-right tnum" :class="v ? '' : 'text-dimmed'">{{ v ? formatTokens(v) : '-' }}</td>
              <td class="text-right tnum text-highlighted">{{ formatTokens(p.total) }}</td>
            </tr>
            <tr>
              <td class="text-muted">{{ tr('All projects') }}</td>
              <td v-for="(v, i) in weekTotals" :key="i" class="text-right tnum text-muted">{{ formatTokens(v) }}</td>
              <td class="text-right tnum text-muted">{{ formatTokens(weekTotals.reduce((a, b) => a + b, 0)) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-sm text-muted py-8 text-center">{{ tr('No usage recorded in range.') }}</p>
    </section>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start">
      <section class="obs-card overflow-hidden min-w-0">
        <div class="obs-panel-head"><h2 class="obs-panel-title">{{ tr('Most expensive sessions') }}</h2><span class="text-xs text-muted">{{ tr('by tokens') }}</span></div>
        <div class="overflow-x-auto">
          <table class="obs-table min-w-[520px]">
            <thead><tr><th>{{ tr('Session') }}</th><th>{{ tr('Project') }}</th><th>{{ tr('Model') }}</th><th>{{ tr('Started') }}</th><th class="!text-right">{{ tr('Tokens') }}</th><th v-if="data?.settings.showCost" class="!text-right">{{ tr('Est.') }}</th></tr></thead>
            <tbody>
              <tr v-for="t in sessionRows" :key="t.id">
                <td class="max-w-[260px]"><NuxtLink :to="{ query: { ...$route.query, session: t.id } }" class="block truncate font-medium text-highlighted hover:underline" :title="t.label">{{ t.label }}</NuxtLink></td>
                <td class="max-w-[140px] truncate text-muted">{{ t.project || t.projectId }}</td>
                <td class="whitespace-nowrap text-muted">{{ t.model }}</td>
                <td class="whitespace-nowrap text-muted">{{ weekLabel(t.startedAt) }}</td>
                <td class="text-right tnum text-highlighted">{{ formatTokens(t.tokens) }}</td>
                <td v-if="data?.settings.showCost" class="text-right tnum text-muted">{{ usdText(t.usd) }}</td>
              </tr>
              <tr v-if="!sessionRows.length"><td colspan="6" class="!py-8 text-center text-muted">{{ tr('No usage recorded in range.') }}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="obs-card min-w-0">
        <div class="obs-panel-head"><h2 class="obs-panel-title">{{ tr('Models used') }}</h2></div>
        <ul v-if="families.length" class="px-3 py-3.5 space-y-3">
          <li v-for="f in families" :key="f.name" class="space-y-1">
            <div class="flex items-baseline gap-2 text-[13px]">
              <span class="text-highlighted">{{ f.name }}</span>
              <span class="text-xs text-dimmed tnum">{{ (f.share * 100).toFixed(f.share < 0.1 ? 1 : 0) }}%</span>
              <span class="ml-auto tnum">{{ formatTokens(f.tokens) }}</span>
              <span v-if="data?.settings.showCost" class="text-xs text-muted tnum">{{ usdText(f.usd) }}</span>
            </div>
            <div class="h-1.5 rounded-[2px] bg-[var(--viz-grid)]"><div class="h-full min-w-0.5 rounded-[2px] bg-[var(--viz-series-1)]" :style="{ width: `${f.share * 100}%` }" /></div>
          </li>
        </ul>
        <p v-else class="text-sm text-muted py-8 text-center">{{ tr('No usage recorded yet.') }}</p>
        <p class="px-3 py-2.5 border-t obs-border text-xs text-dimmed">{{ tr('Main sessions and subagents together') }}<template v-if="data?.settings.showCost">; {{ tr('estimate at API list prices') }}</template>.</p>
      </section>
    </div>

    <section class="obs-card overflow-hidden">
      <div class="obs-panel-head">
        <h2 class="obs-panel-title">{{ tr('Tools') }}</h2>
        <span v-if="toolsSorted.length" class="text-xs text-muted tnum">{{ tr('{n} of {total}', { n: toolRows.length, total: toolsSorted.length }) }}</span>
        <label class="ml-auto flex items-center gap-2 text-xs text-muted">{{ tr('Sort') }}
          <USelect v-model="toolSort" :items="toolSortItems" size="xs" class="w-32" />
        </label>
      </div>
      <div class="overflow-x-auto">
        <table class="obs-table min-w-[560px]">
          <thead><tr><th>{{ tr('Tool') }}</th><th class="!text-right">{{ tr('Calls') }}</th><th class="!text-right">{{ tr('Failure rate') }}</th><th class="!text-right">{{ tr('Avg') }}</th><th class="!text-right">{{ tr('Longest') }}</th></tr></thead>
          <tbody>
            <tr v-for="t in toolRows" :key="t.name">
              <td class="font-medium text-highlighted">{{ t.name }}</td>
              <td class="text-right tnum">{{ formatNumber(t.calls) }}</td>
              <td class="text-right tnum" :class="t.failed / t.calls > 0.2 ? 'text-red-700 dark:text-red-400 font-medium' : t.failed / t.calls >= 0.05 ? 'text-amber-700 dark:text-amber-400' : ''">{{ ((t.failed / t.calls) * 100).toFixed(0) }}%</td>
              <td class="text-right tnum text-muted">{{ t.avgMs != null ? formatDuration(t.avgMs) : '—' }}</td>
              <td class="text-right tnum text-muted">{{ t.maxMs != null ? formatDuration(t.maxMs) : '—' }}</td>
            </tr>
            <tr v-if="!toolsSorted.length"><td colspan="5" class="!py-8 text-center text-muted">{{ tr('No tool calls in range.') }}</td></tr>
          </tbody>
        </table>
      </div>
      <button v-if="toolsSorted.length > TOOLS_TOP" type="button" class="w-full h-[38px] px-3 border-t obs-border text-left text-xs text-muted hover:text-highlighted inline-flex items-center gap-1.5 cursor-pointer" :aria-expanded="toolsAll" @click="toolsAll = !toolsAll">
        <UIcon :name="toolsAll ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3.5" />{{ toolsAll ? tr('Show top {n}', { n: TOOLS_TOP }) : tr('Show all {n} tools', { n: toolsSorted.length }) }}
      </button>
    </section>

    <p class="text-xs text-dimmed">{{ tr('Token counts come from transcripts and can lag a few seconds.') }}</p>
  </div>
</template>
