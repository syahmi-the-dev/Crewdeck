<script setup lang="ts">
// Session ⋯ → Memory files: the CLAUDE.md, rules and auto-memory files Claude Code loads for this session's folder
// (/api/claude/memory), like /memory in a terminal. A click opens one in the code panel, where it can be edited.
const props = defineProps<{ cwd: string }>()
const open = ref(false)
const list = ref<{ path: string, kind: string, size: number, mtime: number }[] | null>(null)
const error = ref('')
const codePanel = useCodePanel()
watch(open, async (v) => {
  if (!v) return
  list.value = null
  error.value = ''
  try { list.value = await $fetch('/api/claude/memory', { query: { cwd: props.cwd } }) } catch (e: any) { error.value = e?.data?.statusMessage || e?.message || tr('Could not list them') }
})
const KIND: Record<string, string> = { user: tr('Your CLAUDE.md (every project)'), project: tr('Project'), local: tr('Project, this machine only'), rules: tr('Rules'), auto: tr('Auto memory') }
function pick(path: string) {
  codePanel.open(path, props.cwd)
  open.value = false
}
defineExpose({ show: () => { open.value = true } })
</script>

<template>
  <UModal v-model:open="open" :title="tr('Memory files')" :description="tr('What Claude Code loads as memory in {folder}. Click one to open it in the code panel.', { folder: cwd })" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <p v-if="error" class="text-sm text-red-600 dark:text-red-400">{{ error }}</p>
      <p v-else-if="!list" class="text-sm text-muted">{{ tr('Looking…') }}</p>
      <p v-else-if="!list.length" class="text-sm text-muted">{{ tr('No memory files apply here yet. /init in a chat writes a CLAUDE.md for the project.') }}</p>
      <ul v-else class="divide-y divide-[var(--ui-border-muted)]">
        <li v-for="f in list" :key="f.path">
          <button type="button" class="w-full text-left px-2 py-1.5 rounded hover:bg-elevated flex items-center gap-3" :title="f.path" @click="pick(f.path)">
            <UIcon name="i-lucide-file-text" class="size-4 shrink-0 text-muted" />
            <span class="flex-1 min-w-0">
              <span class="block truncate font-mono text-[12px] text-highlighted">{{ f.path }}</span>
              <span class="block text-[11px] text-dimmed">{{ KIND[f.kind] ?? f.kind }} · {{ Math.max(1, Math.round(f.size / 1024)) }} KB · {{ tr('≈ {n} tokens', { n: Math.round(f.size / 4).toLocaleString(dateLocale()) }) }} · {{ new Date(f.mtime).toLocaleDateString(dateLocale()) }}</span>
            </span>
          </button>
        </li>
      </ul>
    </template>
  </UModal>
</template>
