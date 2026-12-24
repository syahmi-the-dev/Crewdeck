<script setup lang="ts">
import type { LimitWindow, PlanLimits } from '#shared/types'

// Plan usage limits: 5-hour, weekly and per-model weekly windows (e.g. Fable). They arrive from the hook (status line
// after each reply; hook.mjs --limits after a turn, at most every 3 minutes). Refresh asks the next Claude Code hook
// event for a fresh reading (0 tokens) and waits up to 30 s for it.
const now = useNow()
const open = ref(false)
const limits = ref<PlanLimits | null>(null)
const loading = ref(false)
const failed = ref(false)
const waiting = ref(false)
const noAnswer = ref(false)

async function load() {
  loading.value = true
  try {
    limits.value = await $fetch<PlanLimits | null>('/api/limits')
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
// The navbar % follows new readings while the popover is closed (a local read, no tokens).
const poll = setInterval(() => { if (!waiting.value) load() }, 60_000)
onBeforeUnmount(() => clearInterval(poll))
watch(open, v => v && load())

async function refresh() {
  const before = limits.value?.at ?? 0
  waiting.value = true
  noAnswer.value = false
  try {
    await $fetch('/api/limits/refresh', { method: 'POST' })
    for (let i = 0; i < 15 && (limits.value?.at ?? 0) === before; i++) {
      await new Promise(r => setTimeout(r, 2000))
      await load()
    }
    noAnswer.value = (limits.value?.at ?? 0) === before
  } catch {
    failed.value = true
  } finally {
    waiting.value = false
  }
}

// A window past its reset time no longer applies (Claude Code drops it too).
const current = (w: LimitWindow | null | undefined) => (w && w.resetsAt > now.value ? w : null)
const rows = computed(() => [
  { label: tr('Current session'), hint: tr('5-hour window'), w: current(limits.value?.fiveHour) },
  { label: tr('This week'), hint: tr('all models'), w: current(limits.value?.sevenDay) },
  ...(limits.value?.models ?? []).map(m => ({ label: m.name, hint: tr('this week'), w: current(m) }))
])
const hasReading = computed(() => rows.value.some(r => r.w))
const headline = computed(() => rows.value[0]!.w)
const bar = (p: number) => (p >= 90 ? 'bg-red-500' : p >= 75 ? 'bg-amber-400' : 'bg-[var(--obs-accent-mid)]')
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end' }">
    <UButton
      icon="i-lucide-gauge"
      size="sm"
      color="neutral"
      variant="outline"
      class="tnum"
      :class="!headline || headline.usedPct < 75 ? '' : headline.usedPct < 90 ? 'text-amber-700 dark:text-amber-300' : 'text-red-700 dark:text-red-400'"
      :label="headline ? `${Math.round(headline.usedPct)}%` : undefined"
      :aria-label="headline ? tr('Plan usage limits: {n}% of the 5-hour window used', { n: Math.round(headline.usedPct) }) : tr('Plan usage limits')"
      :title="tr('Plan usage limits')"
    />
    <template #content>
      <div class="w-76 p-3 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[13px] font-semibold text-highlighted">{{ tr('Plan usage limits') }}</p>
          <UButton icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" :loading="loading || waiting" :aria-label="tr('Refresh')" :title="tr('Fetch a fresh reading from Claude Code')" @click="refresh" />
        </div>
        <template v-if="hasReading">
          <div v-for="r in rows" :key="r.label" class="space-y-1">
            <div class="flex items-baseline justify-between gap-2 text-xs">
              <span class="font-medium text-highlighted">{{ r.label }} <span class="font-normal text-muted">{{ r.hint }}</span></span>
              <span v-if="r.w" class="tnum text-highlighted">{{ tr('{n}% used', { n: Math.round(r.w.usedPct) }) }}</span>
            </div>
            <template v-if="r.w">
              <div class="h-1.5 rounded-sm bg-elevated overflow-hidden" role="progressbar" :aria-label="r.label" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(r.w.usedPct)">
                <div class="h-full" :class="bar(r.w.usedPct)" :style="{ width: `${Math.min(100, r.w.usedPct)}%` }" />
              </div>
              <p class="text-[11px] text-muted tnum">{{ tr('Resets in {time}', { time: formatDuration(r.w.resetsAt - now) }) }} · {{ formatDateTime(r.w.resetsAt) }}</p>
            </template>
            <p v-else class="text-[11px] text-muted">{{ tr('No reading') }}</p>
          </div>
          <p class="text-[11px] text-muted">{{ tr('As of {ago}. Updated after Claude Code turns, in any session; no tokens used.', { ago: formatAgo(limits!.at, now) }) }}</p>
        </template>
        <p v-if="waiting" class="text-[11px] text-muted">{{ tr('Asking Claude Code for a fresh reading. It is fetched at the next event of any Claude Code session.') }}</p>
        <p v-else-if="noAnswer" class="text-[11px] text-muted">{{ tr('No new reading yet: no Claude Code session sent an event. It arrives with the next one.') }}</p>
        <p v-else-if="failed" class="text-xs text-muted">{{ tr('Could not reach Crewdeck.') }}</p>
        <p v-else-if="!hasReading" class="text-xs text-muted">
          {{ tr('No reading yet. It arrives after the next Claude Code turn, or press Refresh. Needs the hook:') }}
          <code class="text-highlighted">node hooks/install.mjs</code>
        </p>
      </div>
    </template>
  </UPopover>
</template>
