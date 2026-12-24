<script setup lang="ts">
useHead({ title: `${tr('Approvals')} · Crewdeck` })
import type { OpenApproval } from '#shared/types'
interface A { id: number, session_id: string, agent_id: string, tool_name: string | null, input_summary: string | null, requested_at: number, resolved_at: number | null, outcome: string | null, decision: string | null, approval: OpenApproval, project_name: string, root_path: string, agent_type: string | null, is_main: number, permission_mode: string | null }
const { data, refresh } = useFetch<{ open: A[], recent: A[] }>('/api/approvals')
const live = useLive()
const now = useNow()
const { open } = useInspector()
watch(() => live.value.openApprovals, () => refresh())
watch(() => live.value.lastUpdateAt, debounce(() => refresh(), 2000))
const outcomeClass = (o: string | null) => o === 'allowed' || o === 'answered' ?'text-green-700 dark:text-green-400' : o === 'denied' ? 'text-red-700 dark:text-red-400' : 'text-muted'
const { data: settings } = useFetch<{ remoteApproval: boolean }>('/api/settings', { key: 'approvals-settings' })
const settingsOpen = useSettingsOpen()
const outcome = ref('all')
const outcomeItems = [{ value: 'all', label: tr('Any outcome') }, { value: 'allowed', label: tr('Allowed') }, { value: 'answered', label: tr('Answered') }, { value: 'denied', label: tr('Denied') }, { value: 'superseded', label: tr('Superseded') }, { value: 'elsewhere', label: tr('Elsewhere') }]
// The outcome as shown; the stored value stays English.
const outcomeLabels: Record<string, string> = { allowed: tr('Allowed'), answered: tr('Answered'), denied: tr('Denied'), superseded: tr('Superseded'), elsewhere: tr('Elsewhere'), ended: tr('Ended'), dismissed: tr('Dismissed') }
const recent = computed(() => (data.value?.recent ?? []).filter(a => outcome.value === 'all' || a.outcome === outcome.value))
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[1100px] mx-auto space-y-4">
    <header class="flex flex-wrap items-center gap-2 min-h-8">
      <h1 class="obs-page-title">{{ tr('Approvals') }}</h1>
      <span class="ml-auto flex items-center gap-1.5 text-xs text-muted">
        <span class="obs-dot" :class="settings?.remoteApproval ? 'bg-[var(--obs-accent-mid)]' : 'bg-stone-400 dark:bg-stone-600'" aria-hidden="true" />
        {{ settings?.remoteApproval ? tr('Approve from the browser is on') : tr('Approve from the browser is off') }}
      </span>
      <button type="button" class="text-xs underline text-muted hover:text-highlighted cursor-pointer" @click="settingsOpen = true">{{ tr('Change') }}</button>
    </header>

    <section class="space-y-2">
      <h2 class="obs-label">{{ tr('Waiting now · {n}', { n: data?.open.length ?? 0 }) }}</h2>
      <p v-if="!data?.open.length" class="obs-card px-4 py-5 text-sm text-muted flex items-center gap-2">
        <UIcon name="i-lucide-shield-check" class="size-4 text-green-700 dark:text-green-400" />{{ tr('Nothing is waiting for approval.') }}
      </p>
      <div v-else class="space-y-3">
        <article v-for="a in data.open" :key="a.id" class="obs-card st-needs_approval st-ring p-3 space-y-3">
          <div class="flex flex-wrap items-center gap-2.5 text-[13px]">
            <StatusPill status="needs_approval" />
            <span class="font-semibold text-highlighted">{{ a.project_name }}</span>
            <span class="text-xs text-muted">{{ a.is_main ? tr('Session') : a.agent_type }}</span>
            <span class="font-mono text-[11px] text-dimmed">#{{ shortId(a.session_id) }}</span>
            <span class="ml-auto text-xs text-muted tnum">{{ tr('waiting {time}', { time: formatDuration(now - a.requested_at) }) }}</span>
          </div>
          <ApprovalPrompt :approval="a.approval" />
          <div class="pt-3 border-t obs-border flex flex-wrap items-center justify-end gap-2">
            <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-panel-right-open" @click="open(a.session_id)">{{ tr('Inspect session') }}</UButton>          </div>
        </article>
      </div>
    </section>

    <section class="space-y-2">
      <div class="flex items-center gap-2">
        <h2 class="obs-label">{{ tr('Recent') }}</h2>
        <USelect v-model="outcome" :items="outcomeItems" size="xs" class="ml-auto w-36" :aria-label="tr('Filter by outcome')" />
      </div>
      <div class="obs-card overflow-x-auto">
        <table class="obs-table min-w-[680px]">
          <thead><tr><th>{{ tr('Asked') }}</th><th>{{ tr('Project') }}</th><th>{{ tr('Request') }}</th><th>{{ tr('Outcome') }}</th><th class="!text-right">{{ tr('Waited') }}</th></tr></thead>
          <tbody>
            <tr v-for="a in recent" :key="a.id" tabindex="0" class="hover:bg-elevated/50 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]" @click="open(a.session_id)" @keydown.enter="open(a.session_id)">
              <td class="text-xs text-muted whitespace-nowrap tnum">{{ formatDateTime(a.requested_at) }}</td>
              <td class="font-medium text-highlighted whitespace-nowrap">{{ a.project_name }}</td>
              <td class="max-w-[420px]"><div class="flex items-baseline gap-2 min-w-0"><span class="shrink-0 font-medium">{{ a.tool_name ?? tr('Prompt') }}</span><code class="min-w-0 truncate text-xs text-muted font-mono">{{ a.input_summary }}</code></div></td>
              <td class="text-xs whitespace-nowrap" :class="outcomeClass(a.outcome)"><span class="capitalize">{{ outcomeLabels[a.outcome ?? ''] ?? a.outcome }}</span><span v-if="a.decision" class="text-dimmed"> · {{ tr('from Crewdeck') }}</span></td>
              <td class="text-right text-xs tnum whitespace-nowrap">{{ a.resolved_at ? formatDuration(a.resolved_at - a.requested_at) : '—' }}</td>
            </tr>
            <tr v-if="!recent.length"><td colspan="5" class="!py-8 text-center text-muted">{{ data?.recent.length ? tr('No approvals with this outcome.') : tr('No approvals recorded yet.') }}</td></tr>
          </tbody>
        </table>
      </div>
      <details class="text-xs text-muted">
        <summary class="cursor-pointer hover:text-highlighted">{{ tr('What the outcomes mean') }}</summary>
        <p class="mt-1.5 max-w-prose">{{ tr('"Allowed" means the tool ran after the request. "Superseded" means the turn moved on (for example you sent a new message) before the tool ran. "Elsewhere" means a New Chat\'s request was answered in the Claude app over Remote Control. Requests can be answered in the window that asked, or here while a countdown shows.') }}</p>
      </details>
    </section>
  </div>
</template>
