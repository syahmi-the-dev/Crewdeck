<script setup lang="ts">
import type { Attachment, ChatEntry } from '#shared/types'

// A run of tool calls with nothing else between them, folded into one block. While a call runs the title names it;
// afterwards it says what was done ("Ran 2 commands, read a file"; the terminal look lists the tools instead). Claude's text, thinking or your next message end the run (SessionInspector).
type Tool = Extract<ChatEntry, { kind: 'tool' }>
const props = defineProps<{ tools: Tool[] }>()

const bubbles = useChatBubbles()
const running = computed(() => props.tools.findLast(t => !t.result))
const failed = computed(() => props.tools.filter(t => t.result?.error).length)
const title = computed(() => {
  const r = running.value
  if (r) return tr('Using tools · {tool}', { tool: `${toolLabel(r.name)}${r.summary ? `(${r.summary})` : ''}` })
  if (bubbles.value) return toolsSummary(props.tools)
  const counts = new Map<string, number>()
  for (const t of props.tools) counts.set(toolLabel(t.name), (counts.get(toolLabel(t.name)) ?? 0) + 1)
  const n = props.tools.length
  return trn(n, 'Used {n} tool · {list}', 'Used {n} tools · {list}', { list: [...counts].map(([name, c]) => (c > 1 ? `${name} ×${c}` : name)).join(', ') })
})
// Pictures Claude saw in these calls (renders it read, screenshots), beside the title like in Claude Desktop.
const sessionId = inject<Ref<string> | null>('obs-session-id', null)
const pictures = computed<Attachment[]>(() => props.tools.flatMap(t => Array.from({ length: sessionId?.value ? t.result?.images ?? 0 : 0 }, (_, n) => ({
  ref: `${t.key}:${n}`,
  name: String(t.input?.file_path ?? toolLabel(t.name)).split(/[\\/]/).pop()!,
  kind: 'image' as const,
  url: `/api/sessions/${sessionId!.value}/image?tool=${encodeURIComponent(t.key)}&n=${n}`
}))))
</script>

<template>
  <div class="flex items-start gap-2 min-w-0">
    <details class="group/tools min-w-0 flex-1">
      <summary class="flex items-center gap-2 min-w-0 cursor-pointer list-none text-muted hover:text-highlighted" :class="bubbles ? 'text-[13px]' : 'font-mono text-[12.5px]'">
        <span v-if="!bubbles || running" class="size-1.5 shrink-0 rounded-full" :class="running ? 'bg-[var(--ui-text-dimmed)] obs-pulse' : failed ? 'bg-red-500' : 'bg-green-600 dark:bg-green-500'" aria-hidden="true" />
        <span class="min-w-0 truncate" :title="title">{{ title }}</span>
        <span v-if="bubbles && failed" class="shrink-0 text-red-700 dark:text-red-400">{{ tr('{n} failed', { n: failed }) }}</span>
        <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 group-open/tools:rotate-90 transition-transform" />
      </summary>
      <div class="mt-1.5 ml-[2px] space-y-1.5 border-l obs-border pl-3">
        <ChatLine v-for="t in tools" :key="t.key" :entry="t" :live="t.key === 'live'" />
      </div>
    </details>
    <AttachmentList v-if="pictures.length" :files="pictures" small class="shrink-0 max-w-[45%]" />
  </div>
</template>
