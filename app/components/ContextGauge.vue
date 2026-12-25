<script setup lang="ts">
import type { ContextPart, ContextUsage } from '#shared/types'

// How full the main agent's context window is, like the gauge under Claude Desktop's message box. The percentage
// counts toward the auto-compact point (where Claude Code summarises the chat), or the whole window when that is off.
// Amber from 70 %, red from 90 %. A click lists what fills it (`parts`, a running New Chat only).
// `basic`: only the bar and the percentage, nothing to click (Crew card).
// `canCompact`: offer "Compact session" (New Chat only: other sessions can't run /compact).
const props = defineProps<{ context: ContextUsage, canCompact?: boolean, basic?: boolean }>()
const emit = defineEmits<{ compact: [] }>()
const open = ref(false)

const limit = computed(() => props.context.compactAt ?? props.context.max)
const pct = computed(() => Math.min(100, Math.round(props.context.used / limit.value * 100)))
const tone = computed(() => pct.value >= 90 ? 'text-red-600 dark:text-red-400' : pct.value >= 70 ? 'text-amber-600 dark:text-amber-400' : '')
const colour = computed(() => pct.value >= 90 ? 'var(--color-red-500)' : pct.value >= 70 ? 'var(--color-amber-500)' : 'var(--viz-series-1)')
const title = computed(() => props.context.compactAt ? tr('Context {n}% of the way to auto-compact', { n: pct.value }) : tr('Context {n}% of the way to full', { n: pct.value }))
const share = (n: number) => { const p = n / props.context.max * 100; return p > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%` }

// Each kind keeps its colour (the chart palette's fixed order, main.css); the bar draws them in this order.
const COLOURS = ['messages', 'system_tools', 'mcp_tools', 'system_prompt', 'skills', 'mcp_instructions', 'memory_files']
const slot = (p: ContextPart) => { const i = COLOURS.indexOf(p.id); return i < 0 ? 8 : i + 1 }
const used = computed(() => (props.context.parts ?? []).filter(p => p.kind === 'used').sort((a, b) => slot(a) - slot(b)))
// What the bar draws, in % of the window: every part, or one block when Claude Code gave no parts.
const segments = computed(() => {
  const of = (tokens: number) => tokens / props.context.max * 100
  if (!used.value.length) return [{ id: 'used', name: tr('Used'), tokens: props.context.used, start: 0, width: of(props.context.used), fill: colour.value }]
  let end = 0
  return used.value.map((p) => {
    const start = end
    end += of(p.tokens)
    return { id: p.id, name: p.name, tokens: p.tokens, start, width: of(p.tokens), fill: `var(--viz-cat-${slot(p)})` }
  })
})
const buffer = computed(() => props.context.parts?.find(p => p.kind === 'buffer'))
const rows = computed(() => {
  const of = (k: ContextPart['kind']) => (props.context.parts ?? []).filter(p => p.kind === k)
  return [...[...used.value].sort((a, b) => b.tokens - a.tokens), ...of('buffer'), ...of('free'), ...of('deferred')]
})
</script>

<template>
  <span v-if="basic" class="inline-flex shrink-0 items-center gap-1.5 tnum" :class="tone" role="img" :aria-label="tr('Context {n}% full', { n: pct })" :title="title">
    <span class="h-1.5 w-10 translate-y-px overflow-hidden rounded-full bg-accented"><span class="block h-full rounded-full" :style="{ width: `${pct}%`, background: colour }" /></span>
    {{ pct }}%
  </span>
  <UPopover v-else v-model:open="open" :content="{ align: 'end', side: 'top' }" :ui="{ content: 'rounded-xl' }">
    <button type="button" class="obs-chat-chip tnum" :class="tone" :aria-label="tr('Context {n}% full', { n: pct })" :title="title">
      <span class="h-2 w-7 translate-y-px overflow-hidden rounded-full bg-accented" aria-hidden="true"><span class="block h-full rounded-full" :style="{ width: `${pct}%`, background: colour }" /></span>
      {{ pct }}%
    </button>
    <template #content>
      <div class="w-80 p-3 text-xs space-y-2.5">
        <div class="flex items-baseline justify-between">
          <span class="text-sm font-medium text-highlighted">{{ context.compactAt ? tr('{n}% of the way to auto-compact', { n: pct }) : tr('{n}% used', { n: pct }) }}</span>
          <span class="text-muted tnum">{{ formatTokens(context.used) }} / {{ formatTokens(context.max) }}</span>
        </div>
        <!-- The bar is the whole window. The outer box is its grey outline and the parent of all it shows: parts and
             auto-compact tick sit 1px inside it and are cut off at its edge. crispEdges: the popover often sits on half a
             pixel (zoom, display scaling), and a blended edge row shows orange but hardly blue, so the parts looked uneven. -->
        <div class="overflow-hidden rounded-[2px] bg-[var(--ui-text-dimmed)] p-px" aria-hidden="true">
          <svg class="block h-2 w-full overflow-hidden" shape-rendering="crispEdges">
            <rect width="100%" height="100%" style="fill: var(--ui-bg-accented)" />
            <rect v-for="p in segments" :key="p.id" :x="`${p.start}%`" height="100%" :style="{ width: `${p.width}%`, fill: p.fill }"><title>{{ p.name }} · {{ formatTokens(p.tokens) }}</title></rect>
            <rect v-if="context.compactAt" :x="`${context.compactAt / context.max * 100}%`" width="2" height="100%" style="fill: var(--ui-text-highlighted)"><title>{{ tr('Auto-compact at {tokens}', { tokens: formatTokens(context.compactAt) }) }}</title></rect>
          </svg>
        </div>
        <ul v-if="rows.length" class="max-h-[45vh] space-y-1 overflow-y-auto">
          <li v-for="p in rows" :key="p.id" class="flex items-center gap-2" :class="p.kind === 'used' ? 'text-default' : 'text-dimmed'">
            <span class="size-2 shrink-0 rounded-[2px]" :class="p.kind === 'used' ? '' : 'border border-[var(--ui-border-accented)]'" :style="p.kind === 'used' ? { background: `var(--viz-cat-${slot(p)})` } : undefined" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">{{ p.name }}<span v-if="p.count" class="ml-1.5 text-dimmed tnum">{{ p.count }}</span></span>
            <span class="tnum">{{ formatTokens(p.tokens) }}</span>
            <!-- Deferred tools are loaded only when Claude needs them: not part of the window now. -->
            <span class="w-11 text-right text-dimmed tnum">{{ p.kind === 'deferred' ? '–' : share(p.tokens) }}</span>
          </li>
        </ul>
        <p class="text-muted tnum">
          <template v-if="context.compactAt">{{ context.used < context.compactAt ? tr('{tokens} until auto-compact: Claude Code then summarises the chat and carries on.', { tokens: formatTokens(context.compactAt - context.used) }) : tr('Auto-compact is due: Claude Code then summarises the chat and carries on.') }}</template>
          <template v-else>{{ tr('Auto-compact is off: Claude Code stops when the window is full.') }}</template>
        </p>
        <div class="flex items-center justify-between gap-2">
          <span class="text-dimmed">{{ context.exact ? tr('Claude Code\'s count') : tr('From the last reply\'s tokens') }} · {{ formatClock(context.asOf) }}</span>
          <UButton v-if="canCompact" size="xs" color="neutral" variant="outline" @click="open = false; emit('compact')">{{ tr('Compact session') }}</UButton>
        </div>
      </div>
    </template>
  </UPopover>
</template>
