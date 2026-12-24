<script setup lang="ts">
// Settings → Shortcuts: click a shortcut, press the new keys (Esc cancels). Each can be reset or switched off.
// Kept in this browser. Three groups: the code panel's actions, the editor's commands (CodeMirror), the app's.
const keys = useHotkeys()
const recording = ref<string | null>(null)
const error = ref('')
const filter = ref('')

interface Row { id: string, label: string, hint?: string, group: 'panel' | 'editor' | 'app' }
const ROWS: Row[] = [
  ...HOTKEYS.filter(h => h.panel).map(h => ({ id: h.action, label: h.label, hint: h.hint, group: 'panel' as const })),
  ...EDITOR_KEYS.map(e => ({ id: `ed:${e.id}`, label: e.label, group: 'editor' as const })),
  ...HOTKEYS.filter(h => !h.panel).map(h => ({ id: h.action, label: h.label, hint: h.hint, group: 'app' as const }))
]
const GROUPS: { key: Row['group'], title: string, note: string }[] = [
  { key: 'panel', title: tr('Code panel'), note: tr('While the code panel is open and you are not typing somewhere else. On the same keys as an app shortcut, these win inside the panel.') },
  { key: 'editor', title: tr('Editor'), note: tr('In the code panel\'s editor. A moved or switched-off command stops answering to its old keys.') },
  { key: 'app', title: tr('App'), note: tr('Anywhere in Crewdeck.') }
]
const shown = (g: Row['group']) => ROWS.filter(r => r.group === g && (!filter.value || `${r.label} ${formatCombo(keys.value[r.id] ?? '')}`.toLowerCase().includes(filter.value.toLowerCase())))

function record(id: string) {
  error.value = ''
  recording.value = id
  hotkeyRecording.value = true
  window.addEventListener('keydown', onKey, true)
}
function stop() {
  recording.value = null
  hotkeyRecording.value = false
  window.removeEventListener('keydown', onKey, true)
}
function onKey(e: KeyboardEvent) {
  if (!recording.value) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') { stop(); return }
  const c = comboOf(e)
  if (!c) return // a modifier alone: wait for the key
  // On Windows the Meta key is the Windows key: its combos never reach the page reliably.
  const why = blockedCombo(c, e.metaKey && !isMac)
  if (why) { error.value = why; return }
  keys.value[recording.value] = c
  stop()
}
onBeforeUnmount(stop)

/** Another shortcut on the same keys that would stop this one (panel vs app share on purpose: the panel wins inside it). */
function clash(r: Row): string | null {
  const c = keys.value[r.id]
  if (!c) return null
  const other = ROWS.find(o => o.id !== r.id && keys.value[o.id] === c && !((r.group === 'panel' && o.group === 'app') || (r.group === 'app' && o.group === 'panel')))
  if (!other) return null
  // The window listener (panel, app) runs before the editor's keymap.
  if (r.group === 'editor' && other.group !== 'editor') return tr('Taken by {name} first', { name: other.label })
  return tr('Same keys as {name}', { name: other.label })
}
const isDefault = (id: string) => keys.value[id] === ALL_DEFAULTS[id]
const changed = computed(() => ROWS.some(r => !isDefault(r.id)))
function resetAll() { keys.value = { ...ALL_DEFAULTS } }
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center gap-3">
      <UInput v-model="filter" icon="i-lucide-search" size="sm" :placeholder="tr('Filter shortcuts')" class="w-56" :aria-label="tr('Filter shortcuts')" />
      <UButton v-if="changed" size="sm" color="neutral" variant="outline" icon="i-lucide-rotate-cw" @click="resetAll">{{ tr('Reset all') }}</UButton>
      <span class="ml-auto text-xs text-dimmed">{{ tr('Kept in this browser') }}</span>
    </div>
    <p v-if="error" class="text-xs text-error" role="alert">{{ error }}</p>
    <section v-for="g in GROUPS" :key="g.key" class="space-y-1.5">
      <template v-if="shown(g.key).length">
        <h3 class="text-highlighted font-medium">{{ g.title }}</h3>
        <p class="text-xs text-muted">{{ g.note }}</p>
        <div class="divide-y divide-[var(--ui-border-muted)] border-y obs-border">
          <div v-for="r in shown(g.key)" :key="r.id" class="flex items-center gap-3 py-1.5">
            <div class="flex-1 min-w-0">
              <div class="text-highlighted">{{ r.label }}</div>
              <div v-if="r.hint" class="text-xs text-muted">{{ r.hint }}</div>
              <div v-if="clash(r)" class="text-xs text-amber-700 dark:text-amber-400">{{ clash(r) }}</div>
            </div>
            <UButton
              size="sm" color="neutral" :variant="recording === r.id ? 'soft' : 'outline'" class="min-w-36 justify-center font-mono"
              :class="keys[r.id] ? '' : 'text-dimmed'" :aria-label="tr('Change the shortcut for {name}', { name: r.label })" @click="recording === r.id ? stop() : record(r.id)"
            >{{ recording === r.id ? tr('Press keys… (Esc)') : formatCombo(keys[r.id] ?? '') }}</UButton>
            <UButton
              size="xs" color="neutral" variant="ghost" icon="i-lucide-ban" :class="keys[r.id] ? '' : 'invisible'"
              :title="tr('Turn off {name}', { name: r.label })" :aria-label="tr('Turn off {name}', { name: r.label })" @click="keys[r.id] = ''"
            />
            <UButton
              size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-cw" :class="isDefault(r.id) ? 'invisible' : ''"
              :title="tr('Back to {keys}', { keys: formatCombo(ALL_DEFAULTS[r.id]!) })" :aria-label="tr('Reset {name}', { name: r.label })" @click="keys[r.id] = ALL_DEFAULTS[r.id]!"
            />
          </div>
        </div>
      </template>
    </section>
    <p class="text-xs text-dimmed">{{ isMac ? tr('Keys the browser or {system} keep for themselves (⌘W, ⌘T, ⌘N, ⌘Q, ⌘1–9, F12…) are refused when you record: a page can\'t use them.', { system: systemName }) : tr('Keys the browser or {system} keep for themselves (Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab, Ctrl+1–9, F12, Alt+F4, Windows-key combinations…) are refused when you record: a page can\'t use them.', { system: systemName }) }} {{ tr('{key}+click adds a cursor (mouse, not a key).', { key: isMac ? '⌥' : 'Alt' }) }}</p>
  </div>
</template>
