<script setup lang="ts">
import type { SessionView } from '#shared/types'

// /resume in a New Chat (or "Continue in New Chat"): earlier sessions of this folder, any source, newest first. Picking
// one switches the chat to it (`claude --resume`). Sessions still open in a terminal or the IDE can't be picked:
// two programs on one session would mix their turns.
const props = defineProps<{ projectId: string, current: string }>()
const emit = defineEmits<{ pick: [id: string] }>()

const open = ref(false)
const q = ref('')
const items = ref<SessionView[] | null>(null)
const error = ref('')
const busy = ref<string | null>(null)
let seq = 0
async function load() {
  const mine = ++seq
  error.value = ''
  try {
    const r = await $fetch<{ items: SessionView[] }>('/api/sessions', { query: { project: props.projectId, q: q.value.trim() || undefined, limit: 40 } })
    if (mine === seq) items.value = r.items.filter(s => s.id !== props.current)
  } catch (e: any) {
    if (mine === seq) error.value = e?.data?.statusMessage || e?.message || tr('Could not list sessions')
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 250) })
watch(open, (v) => { if (v) load() })

const OPEN_ELSEWHERE = new Set(['thinking', 'running_tool', 'waiting_subagent', 'needs_approval', 'your_turn', 'failed'])
/** Why a session can't be picked, or null. */
function blocked(s: SessionView): string | null {
  if (s.desk?.alive) return null // runs here: switching just shows it
  if (s.source !== 'Desk' && OPEN_ELSEWHERE.has(s.status)) return tr('still open in {source}', { source: s.source })
  return null
}
async function pick(s: SessionView) {
  if (blocked(s)) return
  busy.value = s.id
  try { emit('pick', s.id); open.value = false } finally { busy.value = null }
}
/** Open with a search already typed (`/resume words`). */
function show(text = '') {
  q.value = text
  open.value = true
}
defineExpose({ show })
</script>

<template>
  <UModal v-model:open="open" :title="tr('Resume a session')" :description="tr('Switch this chat to an earlier session of the folder. Its conversation continues here as a New Chat.')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <UInput v-model="q" icon="i-lucide-search" size="sm" :placeholder="tr('Search titles and conversations…')" class="w-full" autofocus :aria-label="tr('Search sessions')" />
      <p v-if="error" class="mt-2 text-xs text-red-600 dark:text-red-400">{{ error }}</p>
      <p v-else-if="!items" class="mt-3 text-sm text-muted">{{ tr('Loading…') }}</p>
      <p v-else-if="!items.length" class="mt-3 text-sm text-muted">{{ q ? tr('No other sessions in this folder match.') : tr('No other sessions in this folder.') }}</p>
      <ul v-else class="mt-2 max-h-[55vh] overflow-y-auto divide-y divide-[var(--ui-border-muted)]">
        <li v-for="s in items" :key="s.id">
          <button
            type="button" class="w-full text-left px-2 py-2 flex items-start gap-3 rounded"
            :class="blocked(s) ? 'opacity-50 cursor-not-allowed' : 'hover:bg-elevated cursor-pointer'" :disabled="!!blocked(s) || !!busy"
            :title="blocked(s) ? tr('Can\'t continue here: {reason}. End it there first (/exit).', { reason: blocked(s) }) : tr('Continue this session here')" @click="pick(s)"
          >
            <div class="flex-1 min-w-0">
              <div class="truncate text-sm text-highlighted">{{ s.title || s.lastPrompt || tr('Untitled session') }}</div>
              <div class="text-[11px] text-dimmed truncate">
                {{ s.source }} · {{ SESSION_STATUS[s.status]?.label ?? s.status }} · {{ new Date(s.lastEventAt).toLocaleString(dateLocale()) }} · #{{ s.id.slice(0, 6) }}
                <template v-if="blocked(s)"> · {{ blocked(s) }}</template>
              </div>
            </div>
            <UIcon v-if="busy === s.id" name="i-lucide-loader-circle" class="size-4 animate-spin text-muted" />
          </button>
        </li>
      </ul>
    </template>
  </UModal>
</template>
