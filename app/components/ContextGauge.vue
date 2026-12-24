<script setup lang="ts">
import type { ContextPart, ContextUsage } from '#shared/types'

// How full the main agent's context window is, like the gauge under Claude Desktop's message box. The percentage
// counts toward the auto-compact point (where Claude Code summarises the chat), or the whole window when that is off.
// Amber from 70 %, red from 90 %. A click lists what fills it (`parts`, a running New Chat only).
// `canCompact`: offer "Compact session" (New Chat only: other sessions can't run /compact).
const props = defineProps<{ context: ContextUsage, canCompact?: boolean }>()
const emit = defineEmits<{ compact: [] }>()
const open = ref(false)

const limit = computed(() => props.context.compactAt ?? props.context.max)
const pct = computed(() => Math.min(100, Math.round(props.context.used / limit.value * 100)))
const tone = computed(() => pct.value >= 90 ? 'text-red-600 dark:text-red-400' : pct.value >= 70 ? 'text-amber-600 dark:text-amber-400' : '')
const bar = computed(() => pct.value >= 90 ? 'bg-red-500' : pct.value >= 70 ? 'bg-amber-500' : 'bg-[var(--viz-series-1)]')
const share = (n: number) => { const p = n / props.context.max * 100; return p > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%` }

// Each kind keeps its colour (the chart palette's fixed order, main.css); the bar draws them in this order.
const COLOURS = ['messages', 'system_tools', 'mcp_tools', 'system_prompt', 'skills', 'mcp_instructions', 'memory_files']
const slot = (p: ContextPart) => { const i = COLOURS.indexOf(p.id); return i < 0 ? 8 : i + 1 }
const used = computed(() => (props.context.parts ?? []).filter(p => p.kind === 'used').sort((a, b) => slot(a) - slot(b)))
const buffer = computed(() => props.context.parts?.find(p => p.kind === 'buffer'))
const rows = computed(() => {
  const of = (k: ContextPart['kind']) => (props.context.parts ?? []).filter(p => p.kind === k)
  return [...[...used.value].sort((a, b) => b.tokens - a.tokens), ...of('buffer'), ...of('free'), ...of('deferred')]
})
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end', side: 'top' }" :ui="{ content: 'rounded-xl' }">
    <button type="button" class="obs-chat-chip tnum" :class="tone" :aria-label="`Context ${pct}% full`" :title="`Context ${pct}% of the way to ${context.compactAt ? 'auto-compact' : 'full'}`">
      <span class="h-2 w-7 overflow-hidden rounded-full bg-accented" aria-hidden="true"><span class="block h-full rounded-full" :class="bar" :style="{ width: `${pct}%` }" /></span>
      {{ pct }}%
    </button>
    <template #content>
      <div class="w-80 p-3 text-xs space-y-2.5">
        <div class="flex items-baseline justify-between">
          <span class="text-sm font-medium text-highlighted">{{ pct }}% {{ context.compactAt ? 'of the way to auto-compact' : 'used' }}</span>
          <span class="text-muted tnum">{{ formatTokens(context.used) }} / {{ formatTokens(context.max) }}</span>
        </div>
        <!-- The whole window; the tick marks where auto-compact starts. The dividers are drawn inside each part (no gap or
             minimum width), so the parts end where the used tokens end and stay in scale with the tick. -->
        <div class="relative">
          <div class="flex h-2 overflow-hidden rounded-full bg-accented" aria-hidden="true">
            <template v-if="used.length">
              <span v-for="p in used" :key="p.id" class="h-full shadow-[inset_-1px_0_0_var(--ui-bg-accented)]" :title="`${p.name} · ${formatTokens(p.tokens)}`" :style="{ width: `${p.tokens / context.max * 100}%`, background: `var(--viz-cat-${slot(p)})` }" />
            </template>
            <span v-else class="h-full" :class="bar" :style="{ width: `${Math.min(100, context.used / context.max * 100)}%` }" />
          </div>
          <span v-if="context.compactAt" class="absolute -inset-y-0.5 w-0.5 bg-[var(--ui-text-highlighted)]" :style="{ left: `${context.compactAt / context.max * 100}%` }" :title="`Auto-compact at ${formatTokens(context.compactAt)}`" aria-hidden="true" />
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
          <template v-if="context.compactAt">{{ context.used < context.compactAt ? `${formatTokens(context.compactAt - context.used)} until auto-compact` : 'Auto-compact is due' }}: Claude Code then summarises the chat and carries on.</template>
          <template v-else>Auto-compact is off: Claude Code stops when the window is full.</template>
        </p>
        <div class="flex items-center justify-between gap-2">
          <span class="text-dimmed">{{ context.exact ? "Claude Code's count" : "From the last reply's tokens" }} · {{ formatClock(context.asOf) }}</span>
          <UButton v-if="canCompact" size="xs" color="neutral" variant="outline" @click="open = false; emit('compact')">Compact session</UButton>
        </div>
      </div>
    </template>
  </UPopover>
</template>
