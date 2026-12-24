<script setup lang="ts">
import type { ClaudeInventory, SkillUsageReport } from '#shared/types'

// Settings → Claude Code: what Claude Code loads in a folder (plugins, skills, MCP servers, agents, hooks). Read-only:
// it is read from a short headless Claude Code start and the settings files, so it matches what a new session gets.
const { data: projects } = useFetch<{ path: string, name: string }[]>('/api/projects', { key: 'claude-setup-projects' })
const folder = ref('home')
const folderItems = computed(() => [{ label: tr('Home folder (user-wide)'), value: 'home' }, ...(projects.value ?? []).map(p => ({ label: p.name, value: p.path }))])

const inv = ref<ClaudeInventory | null>(null)
const loading = ref(false)
const error = ref('')
let call = 0
async function load(fresh = false) {
  const mine = ++call
  loading.value = true
  error.value = ''
  try {
    const r = await $fetch<ClaudeInventory>('/api/claude/inventory', { query: { cwd: folder.value === 'home' ? undefined : folder.value, fresh: fresh ? '1' : undefined } })
    if (mine === call) inv.value = r
  } catch (e: any) {
    if (mine === call) error.value = e?.data?.statusMessage || e?.message || tr('Could not read Claude Code')
  } finally {
    if (mine === call) loading.value = false
  }
}
watch(folder, () => load(), { immediate: true })

// A skill's SKILL.md, an agent's .md or a hook's settings file opens in the code panel (to read or edit it there).
// The navbar Settings modal sits above the panel, so it closes first.
const codePanel = useCodePanel()
const settingsOpen = useSettingsOpen()
function openFile(file: string) {
  settingsOpen.value = false
  codePanel.open(file, folder.value === 'home' ? null : folder.value)
}


// Skill usage: loaded skills against uses in the last N days (own endpoint: reads the database and transcripts, not Claude Code).
const usageDays = ref('30')
const { data: usage, pending: usagePending, refresh: refreshUsage } = useFetch<SkillUsageReport>('/api/claude/skill-usage', { query: { days: usageDays }, key: 'skill-usage', lazy: true })
const sourceOf = (name: string) => inv.value?.skills.find(k => k.name === name || k.name.split(':').pop() === name.split(':').pop())?.source ?? null

const showBuiltin = ref(false)
const plugins = computed(() => (inv.value?.plugins ?? []).filter(p => showBuiltin.value || !p.builtin))
const tab = ref<'plugins' | 'skills' | 'usage' | 'mcp' | 'agents' | 'hooks' | 'permissions'>('plugins')
// Permissions: the mode that wins is the last scope's (user → project → local), as in Claude Code.
const PERM_KIND = { deny: { label: tr('Deny'), cls: 'text-red-600 dark:text-red-400' }, ask: { label: tr('Ask'), cls: 'text-amber-600 dark:text-amber-400' }, allow: { label: tr('Allow'), cls: 'text-green-600 dark:text-green-400' } } as const
const permRules = computed(() => {
  const order = { deny: 0, ask: 1, allow: 2 }
  return [...(inv.value?.permissions?.rules ?? [])].sort((a, b) => order[a.kind] - order[b.kind] || a.rule.localeCompare(b.rule))
})
const permCount = computed(() => (inv.value?.permissions?.rules.length ?? 0))
const tabs = computed(() => [
  { value: 'plugins', label: tr('Plugins'), n: plugins.value.length },
  { value: 'skills', label: tr('Skills'), n: inv.value?.skills.length },
  { value: 'usage', label: tr('Skill usage'), n: undefined },
  { value: 'mcp', label: tr('MCP servers'), n: inv.value?.mcp.length },
  { value: 'agents', label: tr('Agents'), n: inv.value?.agents.length },
  { value: 'hooks', label: tr('Hooks'), n: inv.value?.hooks.length },
  { value: 'permissions', label: tr('Permissions'), n: permCount.value }
] as const)

// A new tab or folder starts at the top of its list, not at the old list's scroll position.
const root = ref<HTMLElement | null>(null)
watch([tab, folder], () => root.value?.parentElement?.scrollTo({ top: 0 }))

// Long descriptions show two lines; a click shows the rest (no hover tooltips popping up while scrolling).
const expanded = ref(new Set<string>())
const toggle = (k: string) => { const s = new Set(expanded.value); s.has(k) ? s.delete(k) : s.add(k); expanded.value = s }

const MCP_DOT: Record<string, string> = { 'connected': 'bg-green-500', 'pending': 'bg-amber-500', 'needs-auth': 'bg-amber-500', 'failed': 'bg-red-500', 'disabled': 'bg-neutral-400' }
const MCP_LABEL: Record<string, string> = { 'connected': tr('Connected'), 'pending': tr('Connecting'), 'needs-auth': tr('Needs sign-in'), 'failed': tr('Failed'), 'disabled': tr('Off') }
</script>

<template>
  <div ref="root" class="space-y-4">
    <!-- Folder and tabs stay at the top while the list scrolls under them -->
    <div class="sticky -top-5 z-10 -mx-5 -mt-5 px-5 pt-5 pb-3 space-y-3 bg-[var(--obs-surface)] border-b obs-border">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-highlighted">{{ tr('Folder') }}</span>
        <USelect v-model="folder" :items="folderItems" size="sm" class="w-64" :aria-label="tr('Folder')" />
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loading" :aria-label="tr('Read again')" :title="tr('Read again')" @click="load(true)" />
        <span v-if="inv" class="text-xs text-dimmed">{{ tr('Claude Code {version} · as of {time}', { version: inv.version ?? '?', time: formatClock(inv.asOf) }) }}</span>
      </div>
      <p class="text-xs text-dimmed">{{ tr('What a new Claude Code session in this folder loads. Read-only: change these in Claude Code (/plugin, /mcp, /agents, /hooks) or its settings files.') }}</p>

      <p v-if="error" class="text-red-600 dark:text-red-400">{{ error }}</p>
      <p v-for="e in inv?.errors ?? []" :key="e" class="text-xs text-amber-600 dark:text-amber-400">{{ e }}</p>
      <p v-if="loading && !inv" class="text-muted">{{ tr('Asking Claude Code… (a few seconds)') }}</p>

      <div v-if="inv" class="obs-seg obs-seg-sm flex-wrap" role="radiogroup" :aria-label="tr('Show')">
        <button v-for="t in tabs" :key="t.value" type="button" role="radio" :aria-checked="tab === t.value" class="cursor-pointer" @click="tab = t.value">
          {{ t.label }} <span class="text-dimmed tnum">{{ t.n }}</span>
        </button>
      </div>
    </div>

    <template v-if="inv">
      <!-- Plugins -->
      <div v-if="tab === 'plugins'" class="space-y-2">
        <USwitch v-model="showBuiltin" size="xs" :label="tr('Show Claude Code\'s built-in plugins')" />
        <ul v-if="plugins.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="p in plugins" :key="p.id" class="px-3 py-2 flex items-start gap-3">
            <span class="obs-dot mt-1.5" :class="p.enabled ? 'bg-green-500' : 'bg-neutral-400'" :title="p.enabled ? tr('On') : tr('Off')" />
            <div class="flex-1 min-w-0">
              <div class="text-highlighted">{{ p.name }} <span class="text-xs text-dimmed font-mono">{{ p.id }}</span></div>
              <div v-if="p.summary" class="text-xs text-muted">{{ p.summary }}</div>
            </div>
            <span class="shrink-0 text-xs text-dimmed">{{ p.enabled ? tr('On') : tr('Off') }}<template v-if="p.scope"> · {{ p.scope }}</template><template v-if="p.version"> · v{{ p.version }}</template></span>
          </li>
        </ul>
        <p v-else class="text-muted">{{ showBuiltin ? tr('No plugins installed.') : tr('No plugins installed (besides the built-in ones).') }}</p>
      </div>

      <!-- Skills -->
      <div v-else-if="tab === 'skills'">
        <ul v-if="inv.skills.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="s in inv.skills" :key="s.name" class="px-3 py-2">
            <div class="flex items-center gap-2"><span class="font-mono text-highlighted">/{{ s.name }}</span><UBadge v-if="s.source" color="neutral" variant="outline" size="sm">{{ s.source }}</UBadge><button v-if="s.file" type="button" class="ml-auto shrink-0 text-xs text-muted underline hover:text-highlighted cursor-pointer" :title="s.file" @click="openFile(s.file)">{{ tr('Open') }}</button></div>
            <button type="button" class="block w-full text-left text-xs text-muted cursor-pointer hover:text-toned" :class="expanded.has(`s:${s.name}`) ? '' : 'line-clamp-2'" :aria-expanded="expanded.has(`s:${s.name}`)" @click="toggle(`s:${s.name}`)">{{ s.description }}</button>
          </li>
        </ul>
        <p v-else class="text-muted">{{ tr('No skills.') }}</p>
      </div>

      <!-- Skill usage -->
      <div v-else-if="tab === 'usage'" class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-highlighted">{{ tr('Last') }}</span>
          <USelect v-model="usageDays" :items="[{ label: trn(7, '{n} day', '{n} days'), value: '7' }, { label: trn(30, '{n} day', '{n} days'), value: '30' }, { label: trn(90, '{n} day', '{n} days'), value: '90' }]" size="sm" class="w-32" :aria-label="tr('Period')" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="usagePending" :aria-label="tr('Read again')" :title="tr('Read again')" @click="refreshUsage()" />
        </div>
        <template v-if="usage">
          <p class="text-highlighted">
            {{ tr('{unused} of {loaded} loaded skills not used in {days} days: about', { unused: usage.unusedCount, loaded: usage.skills.filter(k => k.loaded).length, days: usage.days }) }}
            <span class="tnum">{{ formatTokens(usage.unusedTokens) }}</span> {{ tr('tokens in every session (estimate).') }}
          </p>
          <ul v-if="usage.skills.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
            <li v-for="k in usage.skills" :key="k.name" class="px-3 py-2 flex items-start gap-3">
              <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2"><span class="font-mono text-highlighted">/{{ k.name }}</span><UBadge v-if="sourceOf(k.name)" color="neutral" variant="outline" size="sm">{{ sourceOf(k.name) }}</UBadge><UBadge v-if="!k.loaded" color="neutral" variant="soft" size="sm">{{ tr('not loaded now') }}</UBadge></div>
                <div v-if="k.description" class="text-xs text-muted line-clamp-1">{{ k.description }}</div>
              </div>
              <div class="shrink-0 text-right text-xs tnum" :class="k.uses || !k.loaded ? 'text-muted' : 'text-amber-600 dark:text-amber-400'">
                <div>{{ k.uses ? trn(k.uses, '{n} use', '{n} uses') : tr('unused') }}<template v-if="k.lastUsed"> · {{ formatAgo(k.lastUsed) }}</template></div>
                <div v-if="k.loaded" class="text-dimmed">{{ tr('~{n} tokens', { n: formatTokens(k.tokens) }) }}</div>
              </div>
            </li>
          </ul>
          <p v-else class="text-muted">{{ tr('No skill listings found in the sessions Claude Code has run here.') }}</p>
          <p class="text-xs text-dimmed">{{ tr("Uses = Skill tool calls plus /name typed as a message, from this dashboard's records.") }} {{ tr("Loaded = listed in the newest sessions ({n} read; every folder, so a project's skills show too).", { n: usage.sessionsRead }) }} {{ tr("Tokens are an estimate (characters of the skill's listing line ÷ 4), not a measurement.") }} {{ tr('Read-only: remove or disable skills in Claude Code (/plugin, the skills folders).') }}</p>
        </template>
        <p v-else class="text-muted">{{ tr('Reading…') }}</p>
      </div>

      <!-- MCP servers -->
      <div v-else-if="tab === 'mcp'" class="space-y-2">
        <ul v-if="inv.mcp.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="m in inv.mcp" :key="m.name" class="px-3 py-2 flex items-start gap-3">
            <span class="obs-dot mt-1.5" :class="MCP_DOT[m.status] ?? 'bg-neutral-400'" />
            <div class="flex-1 min-w-0">
              <div class="text-highlighted">{{ m.name }}</div>
              <div v-if="m.target" class="text-xs text-dimmed font-mono truncate" :title="m.target">{{ m.target }}</div>
              <div v-if="m.error" class="text-xs text-red-600 dark:text-red-400">{{ m.error }}</div>
            </div>
            <span class="shrink-0 text-xs text-dimmed">{{ MCP_LABEL[m.status] ?? m.status }}<template v-if="m.tools != null"> · {{ tr('{n} tools', { n: m.tools }) }}</template><template v-if="m.scope"> · {{ m.scope }}</template></span>
          </li>
        </ul>
        <p v-else class="text-muted">{{ tr('No MCP servers.') }}</p>
        <p class="text-xs text-dimmed">{{ tr('Status as a fresh headless session sees it. Servers that need sign-in are connected with /mcp in Claude Code.') }}</p>
      </div>

      <!-- Agents -->
      <div v-else-if="tab === 'agents'">
        <ul class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="a in inv.agents" :key="a.name" class="px-3 py-2">
            <div class="flex items-center gap-2"><span class="text-highlighted">{{ a.name }}</span><span v-if="a.model" class="text-xs text-dimmed">{{ tr('model: {name}', { name: a.model }) }}</span><button v-if="a.file" type="button" class="ml-auto shrink-0 text-xs text-muted underline hover:text-highlighted cursor-pointer" :title="a.file" @click="openFile(a.file)">{{ tr('Open') }}</button></div>
            <button type="button" class="block w-full text-left text-xs text-muted cursor-pointer hover:text-toned" :class="expanded.has(`a:${a.name}`) ? '' : 'line-clamp-2'" :aria-expanded="expanded.has(`a:${a.name}`)" @click="toggle(`a:${a.name}`)">{{ a.description }}</button>
          </li>
        </ul>
        <p v-if="inv.outputStyles.length" class="mt-3 text-xs text-dimmed">{{ tr('Output styles: {names}', { names: inv.outputStyles.join(', ') }) }}</p>
      </div>

      <!-- Hooks -->
      <div v-else-if="tab === 'hooks'" class="space-y-2">
        <ul v-if="inv.hooks.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="(h, i) in inv.hooks" :key="i" class="px-3 py-2">
            <div class="flex items-center gap-2">
              <span class="text-highlighted">{{ h.event }}</span>
              <span v-if="h.matcher" class="text-xs text-muted font-mono truncate" :title="h.matcher">{{ h.matcher }}</span>
              <UBadge v-if="h.observer" color="primary" variant="soft" size="sm">Crewdeck</UBadge>
              <span class="ml-auto shrink-0 text-xs text-dimmed">{{ h.scope }}</span>
              <button v-if="h.file" type="button" class="shrink-0 text-xs text-muted underline hover:text-highlighted cursor-pointer" :title="h.file" @click="openFile(h.file)">{{ tr('Open') }}</button>
            </div>
            <div class="text-xs text-dimmed font-mono break-all">{{ h.command }}</div>
          </li>
        </ul>
        <p v-else class="text-muted">{{ tr('No hooks in the settings files.') }}</p>
        <p class="text-xs text-dimmed">{{ tr('From ~/.claude/settings.json and this folder\'s .claude/settings(.local).json. Hooks that plugins bring are not listed.') }}</p>
      </div>

      <!-- Permissions -->
      <div v-else-if="tab === 'permissions'" class="space-y-3">
        <div v-if="inv.permissions?.defaultMode.length" class="text-sm">
          <span class="text-highlighted mr-1">{{ tr('Default mode:') }}</span>
          <template v-for="(m, i) in inv.permissions.defaultMode" :key="i">
            <span :class="i === inv.permissions.defaultMode.length - 1 ? 'font-mono text-highlighted' : 'font-mono text-dimmed line-through'">{{ m.mode }}</span>
            <span class="text-xs text-dimmed"> ({{ m.scope }})</span><span v-if="i < inv.permissions.defaultMode.length - 1" class="text-dimmed"> → </span>
          </template>
        </div>
        <ul v-if="permRules.length" class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="(r, i) in permRules" :key="i" class="px-3 py-1.5 flex items-center gap-3">
            <span class="w-10 shrink-0 text-xs font-medium" :class="PERM_KIND[r.kind].cls">{{ PERM_KIND[r.kind].label }}</span>
            <span class="flex-1 min-w-0 font-mono text-xs text-highlighted break-all">{{ r.rule }}</span>
            <span class="shrink-0 text-xs text-dimmed">{{ r.scope }}</span>
            <button type="button" class="shrink-0 text-xs text-muted underline hover:text-highlighted cursor-pointer" :title="r.file" @click="openFile(r.file)">{{ tr('Open') }}</button>
          </li>
        </ul>
        <p v-else class="text-muted">{{ tr('No permission rules in the settings files.') }}</p>
        <div v-if="inv.permissions?.directories.length" class="text-xs">
          <span class="text-highlighted">{{ tr('Extra folders Claude may use:') }}</span>
          <span v-for="(d, i) in inv.permissions.directories" :key="i" class="font-mono text-muted"> {{ d.path }} <span class="text-dimmed">({{ d.scope }})</span></span>
        </div>
        <p class="text-xs text-dimmed">{{ tr('From ~/.claude/settings.json and this folder\'s .claude/settings(.local).json. Deny wins over ask, ask over allow. Managed (organisation) settings and rules added for one session are not listed. Read-only: change them with /permissions in Claude Code or in the file (Open).') }}</p>
      </div>
    </template>
  </div>
</template>
