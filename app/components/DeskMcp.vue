<script setup lang="ts">
import type { McpServerInfo } from '#shared/types'

// A running Desk chat's MCP servers: status, on/off and reconnect, through the chat's own Claude Code (mcp_status,
// mcp_toggle, mcp_reconnect). Opened from the message box's + menu or /mcp. On/off is saved by Claude Code for the chat's folder, like /mcp.
const props = defineProps<{ sessionId: string }>()
const open = ref(false)
const list = ref<McpServerInfo[] | null>(null)
const busy = ref<string | null>(null)
const error = ref('')

async function run(body?: { name: string, op: 'on' | 'off' | 'reconnect' }) {
  error.value = ''
  busy.value = body?.name ?? '*'
  try {
    list.value = await $fetch<McpServerInfo[]>(`/api/desk/${props.sessionId}/mcp`, body ? { method: 'POST', body } : {})
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || tr('Claude Code did not answer')
  } finally {
    busy.value = null
  }
}
watch(open, (v) => { if (v) run() })
defineExpose({ show: () => { open.value = true } })

// Like /mcp in Claude Code: a filter, servers grouped by where they come from (with counts), a status pill each.
const filter = ref('')
const GROUPS: [string, string][] = [['local', tr('Local')], ['project', tr('Project')], ['user', tr('User')], ['plugin', tr('Plugins')], ['claudeai', 'claude.ai'], ['dynamic', tr('Built-in')], ['enterprise', tr('Managed')]]
const groups = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const shown = (list.value ?? []).filter(m => !q || m.name.toLowerCase().includes(q) || (m.target ?? '').toLowerCase().includes(q))
  const known = new Set(GROUPS.map(g => g[0]))
  return [...GROUPS, ['other', tr('Other')] as [string, string]]
    .map(([key, label]) => ({ key, label, items: shown.filter(m => key === 'other' ? !known.has(m.scope ?? '') : m.scope === key).sort((x, y) => x.name.localeCompare(y.name)) }))
    .filter(g => g.items.length)
})
const PILL: Record<string, { label: string, icon: string, cls: string }> = {
  'connected': { label: tr('Connected'), icon: 'i-lucide-check', cls: 'bg-green-600/15 text-green-700 ring-green-600/40 dark:text-green-300' },
  'pending': { label: tr('Connecting'), icon: 'i-lucide-loader-circle', cls: 'bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300' },
  'needs-auth': { label: tr('Needs auth'), icon: 'i-lucide-triangle-alert', cls: 'bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300' },
  'failed': { label: tr('Failed'), icon: 'i-lucide-circle-x', cls: 'bg-red-600/15 text-red-700 ring-red-600/40 dark:text-red-300' },
  'disabled': { label: tr('Off'), icon: 'i-lucide-circle-off', cls: 'bg-elevated text-muted ring-[var(--ui-border)]' },
}
const pill = (status: string) => PILL[status] ?? { label: status, icon: 'i-lucide-circle-help', cls: 'bg-elevated text-muted ring-[var(--ui-border)]' }
const counts = computed(() => {
  const l = list.value ?? []
  return { on: l.filter(m => m.status === 'connected').length, all: l.length }
})
</script>

<template>
  <UPopover v-model:open="open" :content="{ side: 'top', align: 'start' }" :ui="{ content: 'rounded-xl' }">
    <template #anchor><span class="absolute left-0 top-0" aria-hidden="true" /></template>
    <template #content>
      <div class="w-[28rem] max-w-[90vw] max-h-[70vh] flex flex-col text-[13px]">
        <div class="obs-panel-head !min-h-9 px-3">
          <span class="obs-panel-title">{{ tr('MCP servers') }}</span>
          <span v-if="list" class="text-[11px] text-dimmed">{{ tr('{on} of {all} connected', { on: counts.on, all: counts.all }) }}</span>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" class="ml-auto" :loading="busy === '*'" :aria-label="tr('Refresh')" @click="run()" />
        </div>
        <div v-if="list?.length" class="px-3 pt-2">
          <UInput v-model="filter" size="xs" icon="i-lucide-search" :placeholder="tr('Filter servers…')" :aria-label="tr('Filter servers')" class="w-full" autofocus />
        </div>
        <p v-if="error" class="px-3 py-2 text-xs text-red-600 dark:text-red-400">{{ error }}</p>
        <p v-if="!list && !error" class="px-3 py-2 text-muted">{{ tr('Asking Claude Code…') }}</p>
        <div v-else-if="list?.length" class="overflow-y-auto px-3 pb-2">
          <section v-for="g in groups" :key="g.key" class="pt-2">
            <h3 class="text-[11px] font-medium text-muted mb-1">{{ g.label }} ({{ g.items.length }})</h3>
            <ul class="space-y-1">
              <li v-for="m in g.items" :key="m.name" class="rounded border obs-border px-2.5 py-1.5 flex items-center gap-2">
                <div class="flex-1 min-w-0">
                  <div class="truncate font-mono text-[12px] text-highlighted" :title="m.target ?? m.name">{{ m.name }}</div>
                  <div v-if="m.tools != null || m.error" class="text-[11px] truncate" :class="m.error ? 'text-red-600 dark:text-red-400' : 'text-dimmed'" :title="m.error ?? undefined">{{ m.error ?? tr('{n} tools', { n: m.tools }) }}</div>
                </div>
                <span class="shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ring-1" :class="pill(m.status).cls">
                  <UIcon :name="pill(m.status).icon" class="size-3" :class="m.status === 'pending' && 'animate-spin'" />{{ pill(m.status).label }}
                </span>
                <UButton
                  v-if="m.status !== 'disabled'" size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-cw" :loading="busy === m.name" :disabled="!!busy"
                  :aria-label="tr('Reconnect {name}', { name: m.name })" :title="tr('Reconnect')" @click="run({ name: m.name, op: 'reconnect' })"
                />
                <USwitch :model-value="m.status !== 'disabled'" size="xs" :disabled="!!busy" :aria-label="tr('{name} on or off', { name: m.name })" @update:model-value="(v: boolean) => run({ name: m.name, op: v ? 'on' : 'off' })" />
              </li>
            </ul>
          </section>
          <p v-if="!groups.length" class="py-2 text-muted">{{ tr('No server matches.') }}</p>
        </div>
        <p v-else-if="list" class="px-3 py-2 text-muted">{{ tr('No MCP servers in this chat.') }}</p>
        <p class="px-3 py-2 border-t obs-border text-[11px] text-dimmed">{{ tr('On/off is saved for this folder, like /mcp in Claude Code: later sessions here get it too. "Needs auth": sign in from /mcp in a Claude Code terminal or on claude.ai.') }}</p>
      </div>
    </template>
  </UPopover>
</template>
