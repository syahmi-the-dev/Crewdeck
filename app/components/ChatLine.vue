<script setup lang="ts">
import type { ChatEntry } from '#shared/types'

// One line of the session panel's conversation. Settings → Chat look: like Claude Desktop (your messages in bubbles on
// the right, Claude's text plain, quiet tool lines) or like the Claude Code terminal ("> " for your messages, a dot
// before Claude's text and tool calls, "⎿" before a tool's result).
// `live`: the block Claude is streaming now (New Chat), still growing.
// `rewind`: your message in a New Chat that is not working: a "Rewind" link goes back to just before it.
const props = defineProps<{ entry: ChatEntry, live?: boolean, rewind?: boolean }>()
const emit = defineEmits<{ rewind: [] }>()
const bubbles = useChatBubbles()

const e = computed(() => props.entry)
const tool = computed(() => (e.value.kind === 'tool' ? e.value : null))
const toolName = computed(() => toolLabel(tool.value?.name ?? ''))
const sizeOf = (v: unknown) => Number(/^\[(\d+) lines/.exec(String(v ?? ''))?.[1] ?? 0)
const linesText = (n: number) => trn(n, '{n} line', '{n} lines')

// What Claude Code prints under the call instead of the raw result, where it has a short form.
const resultSummary = computed(() => {
  const t = tool.value
  if (!t?.result || t.result.error) return null
  const i = t.input ?? {}
  // With a diff: Claude Code's own wording.
  if (t.diff) {
    return t.name === 'Write' && !t.diff.removed
      ? trn(t.diff.added, 'Wrote {n} line', 'Wrote {n} lines')
      : tr('Updated with {added} and {removed}', { added: trn(t.diff.added, '{n} addition', '{n} additions'), removed: trn(t.diff.removed, '{n} removal', '{n} removals') })
  }
  switch (t.name) {
    case 'Read': return t.result.images ? tr('Read image') : trn(t.result.lines, 'Read {n} line', 'Read {n} lines')
    case 'Write': return trn(sizeOf(i.content), 'Wrote {n} line', 'Wrote {n} lines')
    case 'Edit': return tr('Updated · +{added} −{removed} lines', { added: sizeOf(i.new_string), removed: sizeOf(i.old_string) })
    case 'MultiEdit': return tr('Updated · {n} edits', { n: Array.isArray(i.edits) ? i.edits.length : 0 })
    default: return t.result.text ? null : tr('Done')
  }
})
// A finished call whose result is raw output (no short form above): shown collapsed.
const rawResult = computed(() => !!tool.value?.result && !todos.value && !resultSummary.value)
// A result that is JSON (many MCP tools and commands): laid out and coloured like a code block.
const jsonResult = computed(() => (rawResult.value && moreLines.value <= 0 ? formatJson(tool.value!.result!.text ?? '') : null))
// The server may send only the first part of a long result.
const moreLines = computed(() => (tool.value?.result?.lines ?? 0) - (tool.value?.result?.text ?? '').split('\n').length)
const todos = computed(() => (Array.isArray(tool.value?.input?.todos) ? tool.value!.input!.todos as { content: string, status: string }[] : null))
// Read / Edit / Write: the file opens in the code panel; after an edit at the first changed lines, after a ranged
// Read at those lines.
const codeRoot = inject<Ref<string | null> | null>('obs-code-root', null)
const codePanel = useCodePanel()
const fileRef = computed(() => {
  const t = tool.value
  const path = t && ['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(t.name) ? t.input?.file_path ?? t.input?.notebook_path : null
  if (typeof path !== 'string' || !path) return null
  const h = t!.diff?.hunks[0]
  if (h) {
    let n = h.newStart
    const added: number[] = []
    for (const l of h.lines) {
      if (l.startsWith('+')) added.push(n++)
      else if (!l.startsWith('-')) n++
    }
    const from = added[0] ?? h.newStart
    return `${path}:${from}-${added.at(-1) ?? from}`
  }
  const off = Number(t!.input?.offset)
  if (t!.name === 'Read' && off > 0) return `${path}:${off}-${off + Math.max(0, (Number(t!.input?.limit) || 1) - 1)}`
  return path
})
const openFile = () => { if (fileRef.value) codePanel.open(fileRef.value, codeRoot?.value) }

// Your message: ``` blocks (or a message that is only JSON) drawn like Claude's, web links made clickable, the rest plain text
// (trailing punctuation stays outside a link).
const userParts = computed(() => {
  if (e.value.kind !== 'user') return []
  const parts: { text: string, url?: string, code?: boolean }[] = []
  const whole = String(e.value.text ?? '')
  const json = formatJson(whole)
  if (json) return [{ text: `\`\`\`json\n${json}\n\`\`\``, code: true }]
  for (const [k, piece] of whole.split(/^(```[^\n`]*\n[\s\S]*?\n```)[ \t]*$/m).entries()) {
    if (k % 2) { parts.push({ text: piece, code: true }); continue }
    const plain = piece.replace(/^\n|\n$/g, '')
    for (const [i, s] of plain.split(/(https?:\/\/[^\s<>"'`]+)/).entries()) {
      if (i % 2 === 0) { if (s) parts.push({ text: s }); continue }
      const url = s.replace(/[.,;:!?)\]}]+$/, '')
      parts.push({ text: url, url }, ...(url.length < s.length ? [{ text: s.slice(url.length) }] : []))
    }
  }
  return parts
})

const dot = computed(() => {
  const t = tool.value
  if (!t) return 'bg-[var(--ui-text-highlighted)]'
  if (!t.result) return 'bg-[var(--ui-text-dimmed)] obs-pulse'
  return t.result.error ? 'bg-red-500' : 'bg-green-600 dark:bg-green-500'
})
</script>

<template>
  <!-- Desktop look: your message as a bubble on the right; its time and Rewind show while the mouse or focus is on it -->
  <div v-if="e.kind === 'user' && bubbles" class="group/msg flex flex-col items-end gap-1 pl-10">
    <div class="max-w-[85%] rounded-2xl bg-elevated px-4 py-2.5">
      <div class="text-sm text-highlighted whitespace-pre-wrap break-words"><template v-for="(p, i) in userParts" :key="i"><Markdown v-if="p.code" :text="p.text" class="my-1.5 whitespace-normal" /><a v-else-if="p.url" :href="p.url" target="_blank" rel="noopener noreferrer" class="underline decoration-dotted underline-offset-2 hover:text-primary break-all">{{ p.text }}</a><template v-else>{{ p.text }}</template></template></div>
    </div>
    <AttachmentList v-if="e.attachments?.length" :files="e.attachments" class="max-w-[85%]" />
    <span class="h-4 text-[11px] text-dimmed transition-opacity opacity-0 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 pointer-coarse:opacity-100"><button v-if="rewind" type="button" class="mr-1.5 underline hover:text-highlighted cursor-pointer" :title="tr('Go back to just before this message: restore files, the conversation or both')" @click="emit('rewind')">{{ tr('Rewind') }}</button>{{ e.via === 'observer' ? `${tr('from Crewdeck')} · ` : '' }}{{ formatClock(e.ts) }}</span>
  </div>

  <!-- Desktop look: Claude's text, plain -->
  <Markdown v-else-if="e.kind === 'assistant' && bubbles" :text="e.text" class="min-w-0 text-default" />

  <!-- Your message -->
  <div v-else-if="e.kind === 'user'" class="flex flex-col gap-1">
    <div class="flex gap-2 rounded-md bg-elevated px-3 py-2">
      <span class="font-mono text-sm text-dimmed select-none" aria-hidden="true">&gt;</span>
      <div class="min-w-0 flex-1 text-sm text-highlighted whitespace-pre-wrap break-words"><template v-for="(p, i) in userParts" :key="i"><Markdown v-if="p.code" :text="p.text" class="my-1.5 whitespace-normal" /><a v-else-if="p.url" :href="p.url" target="_blank" rel="noopener noreferrer" class="underline decoration-dotted underline-offset-2 hover:text-primary break-all">{{ p.text }}</a><template v-else>{{ p.text }}</template></template></div>
    </div>
    <AttachmentList v-if="e.attachments?.length" :files="e.attachments" class="pl-5" />
    <span class="pl-5 text-[11px] text-dimmed">{{ e.via === 'observer' ? `${tr('from Crewdeck')} · ` : '' }}{{ formatClock(e.ts) }}<button v-if="rewind" type="button" class="ml-2 underline hover:text-highlighted cursor-pointer" :title="tr('Go back to just before this message: restore files, the conversation or both')" @click="emit('rewind')">{{ tr('Rewind') }}</button></span>
  </div>

  <!-- Thinking: a summary when Claude Code shares it (New Chat), otherwise only that Claude thought -->
  <div v-else-if="e.kind === 'thinking'" class="pl-0.5 text-[13px] italic text-dimmed">
    <template v-if="live">
      <div class="flex items-center gap-1.5 not-italic"><span class="obs-pulse" aria-hidden="true">✻</span><span class="italic">{{ tr('Thinking…') }}</span></div>
      <p v-if="e.text" class="mt-1 ml-5 whitespace-pre-wrap line-clamp-6">{{ e.text }}</p>
    </template>
    <details v-else-if="e.text" class="group">
      <summary class="cursor-pointer list-none flex items-center gap-1.5 hover:text-muted">
        <span class="not-italic" aria-hidden="true">∴</span><span class="truncate">{{ tr('Thought · {text}', { text: e.text.split('\n')[0] }) }}</span>
        <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 not-italic group-open:rotate-90 transition-transform" />
      </summary>
      <p class="mt-1 ml-5 whitespace-pre-wrap">{{ e.text }}</p>
    </details>
    <div v-else class="flex items-center gap-1.5"><span class="not-italic" aria-hidden="true">∴</span>{{ tr('Thought') }}</div>
  </div>

  <!-- Claude's text -->
  <div v-else-if="e.kind === 'assistant'" class="flex gap-2 min-w-0">
    <span class="mt-[9px] size-1.5 shrink-0 rounded-full" :class="[dot, live ? 'obs-pulse' : '']" aria-hidden="true" />
    <Markdown :text="e.text" class="min-w-0 flex-1 text-default" />
  </div>

  <!-- Built-in command output (/context, /usage …) -->
  <div v-else-if="e.kind === 'output'" class="flex gap-2 pl-0.5 min-w-0">
    <span class="font-mono text-xs text-dimmed select-none" aria-hidden="true">⎿</span>
    <Markdown :text="e.text" class="min-w-0 flex-1 text-muted [&_table]:text-xs" />
  </div>

  <!-- Tool call with a raw result (Grep, Bash, Glob…): collapsed to its call line; errors start open -->
  <details v-else-if="rawResult" class="group min-w-0" :class="bubbles ? 'text-[13px]' : 'font-mono text-[12.5px]'" :open="!!tool!.result!.error">
    <summary class="flex gap-2 items-baseline min-w-0 cursor-pointer list-none hover:[&_.obs-tool-name]:underline">
      <span v-if="!bubbles || !tool!.result || tool!.result.error" class="relative top-[-1px] size-1.5 shrink-0 rounded-full self-center" :class="dot" aria-hidden="true" />
      <span class="min-w-0 truncate" :title="tool!.summary ?? ''"><span class="obs-tool-name font-semibold text-highlighted">{{ toolName }}</span><span v-if="tool!.summary" class="text-muted">({{ tool!.summary }})</span></span>
      <span class="shrink-0 text-dimmed">{{ linesText(tool!.result!.lines) }}</span>
      <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 self-center text-dimmed group-open:rotate-90 transition-transform" />
    </summary>
    <div class="flex gap-2 pl-0.5 text-muted min-w-0">
      <span v-if="!bubbles" class="text-dimmed select-none" aria-hidden="true">⎿</span>
      <Markdown v-if="jsonResult" :text="`\`\`\`json\n${jsonResult}\n\`\`\``" class="min-w-0 flex-1 mt-1" />
      <pre v-else class="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[12.5px]" :class="tool!.result!.error ? 'text-red-700 dark:text-red-400' : ''">{{ tool!.result!.text }}<span v-if="moreLines > 0" class="text-dimmed">{{ `\n${tr('… +{n} lines', { n: moreLines })}` }}</span></pre>
    </div>
  </details>

  <!-- Tool call and its result -->
  <div v-else-if="tool" class="min-w-0" :class="bubbles ? 'text-[13px]' : 'font-mono text-[12.5px]'">
    <div class="flex gap-2 items-baseline min-w-0">
      <span v-if="!bubbles || !tool!.result || tool!.result.error" class="relative top-[-1px] size-1.5 shrink-0 rounded-full self-center" :class="dot" aria-hidden="true" />
      <span class="min-w-0 truncate" :title="tool.summary ?? ''"><span class="font-semibold text-highlighted">{{ toolName }}</span><button
        v-if="tool.summary && fileRef" type="button" class="text-muted hover:text-highlighted underline decoration-dotted decoration-[var(--obs-accent)] underline-offset-2"
        :title="tr('Open {path} in the code panel', { path: tool.input?.file_path ?? '' })" @click="openFile"
      >({{ tool.summary }})</button><span v-else-if="tool.summary" class="text-muted">({{ tool.summary }})</span></span>
    </div>
    <div class="flex gap-2 pl-0.5 text-muted min-w-0">
      <span v-if="!bubbles" class="text-dimmed select-none" aria-hidden="true">⎿</span>
      <div class="min-w-0 flex-1">
        <ul v-if="todos" class="space-y-0.5">
          <li v-for="(t, i) in todos" :key="i" class="flex gap-1.5" :class="t.status === 'completed' ? 'line-through text-dimmed' : t.status === 'in_progress' ? 'text-highlighted' : ''">
            <span aria-hidden="true">{{ t.status === 'completed' ? '☒' : '☐' }}</span><span class="font-sans text-[13px]">{{ t.content }}</span>
          </li>
        </ul>
        <span v-else-if="!tool.result" class="obs-pulse">{{ live ? tr('Preparing…') : tr('Running…') }}</span>
        <template v-else-if="resultSummary">
          <span>{{ resultSummary }}</span>
          <DiffView v-if="tool.diff" :diff="tool.diff" class="font-mono" />
        </template>
      </div>
    </div>
  </div>
</template>
