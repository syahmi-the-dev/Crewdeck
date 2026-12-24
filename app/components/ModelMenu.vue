<script setup lang="ts">
// Under a running New Chat's message box: its model and effort ("Opus 5.6 High"), like in Claude Desktop. The number
// keys pick a model while the menu is open; older models are under "More models". A change counts from the next turn.
const props = defineProps<{ desk: { model: string | null, effort: string | null } }>()
const emit = defineEmits<{ set: [body: { model?: string, effort?: string }] }>()
const open = ref(false)

const list = useDeskModels()
// Until Claude Code's own list is there: the names that always work.
const FALLBACK = ['opus', 'fable', 'sonnet', 'haiku'].map(v => ({ value: v, id: v, label: titleCase(v), effort: null, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], older: false }))
const models = computed(() => list.value.length ? list.value.filter(m => m.value !== 'default') : FALLBACK)
const running = computed(() => (props.desk.model ?? '').replace(/\[.*\]$/, ''))
const current = computed(() => models.value.find(m => m.id === running.value || m.value === running.value) ?? (list.value.length ? undefined : models.value.find(m => running.value.includes(m.value))))
const defaultId = computed(() => list.value.find(m => m.value === 'default')?.id)
const main = computed(() => models.value.filter(m => !m.older))

const EFFORTS: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra', max: 'Max' }
// A model without effort levels (Haiku 4.5) shows none, though the chat still keeps the last one chosen.
const effort = computed(() => props.desk.effort && current.value?.efforts.length !== 0 ? EFFORTS[props.desk.effort] ?? props.desk.effort : null)
const label = computed(() => current.value?.label ?? modelEffortLabel(running.value, null) ?? 'Model')

const modelItem = (m: (typeof models.value)[number], i?: number) => ({
  label: m.label, type: 'checkbox' as const, checked: m === current.value, badge: m.id === defaultId.value ? 'Default' : undefined,
  kbds: i === undefined || m === current.value ? undefined : [{ value: String(i + 1), class: 'bg-transparent ring-0 text-dimmed' }], // plain number; the check mark takes its place
  onSelect: () => emit('set', { model: m.value })
})
const items = computed(() => {
  const efforts = current.value?.efforts ?? Object.keys(EFFORTS)
  const older = models.value.filter(m => m.older)
  return [
    main.value.map((m, i) => modelItem(m, i)),
    [
      ...(efforts.length
        ? [{
            label: effort.value ? `Effort (${effort.value})` : 'Effort',
            children: [
              [{ type: 'label' as const, label: 'More effort: more thorough, slower, more tokens', class: 'font-normal text-muted text-xs' }],
              efforts.map(e => ({ label: EFFORTS[e] ?? e, type: 'checkbox' as const, checked: e === props.desk.effort, badge: e === current.value?.effort ? 'Default' : undefined, onSelect: () => emit('set', { effort: e }) }))
            ]
          }]
        : []),
      ...(older.length ? [{ label: 'More models', children: [older.map(m => modelItem(m))] }] : [])
    ]
  ].filter(g => g.length)
})

function onKey(e: KeyboardEvent) {
  const m = e.ctrlKey || e.metaKey || e.altKey ? undefined : main.value[Number(e.key) - 1]
  if (!m) return
  e.preventDefault()
  e.stopPropagation()
  open.value = false
  emit('set', { model: m.value })
}
watch(open, v => v ? window.addEventListener('keydown', onKey, true) : window.removeEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <UDropdownMenu v-model:open="open" :items="items" size="sm" :content="{ side: 'top', align: 'end' }" :ui="{ content: 'min-w-56 rounded-xl' }">
    <button type="button" class="obs-chat-chip" title="Model and effort for the next turn" :aria-label="`Model and effort: ${label} ${effort ?? ''}`">
      <span class="text-highlighted">{{ label }}</span><span v-if="effort">{{ effort }}</span>
    </button>
    <template #item-label="{ item }">
      {{ item.label }}<span v-if="(item as any).badge" class="ml-1.5 rounded bg-elevated px-1 py-px text-[10.5px] text-muted">{{ (item as any).badge }}</span>
    </template>
  </UDropdownMenu>
</template>
