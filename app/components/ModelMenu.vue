<script setup lang="ts">
// Under a running New Chat's message box: its model, effort and Ultracode ("Opus 5.6 High · Ultracode"), like in Claude Desktop. The number
// keys pick a model while the menu is open; older models are under "More models". A change counts from the next turn.
const props = defineProps<{ desk: { model: string | null, effort: string | null, ultracode?: boolean, ultraAvailable?: boolean } }>()
const emit = defineEmits<{ set: [body: { model?: string, effort?: string, ultracode?: boolean }] }>()
const open = ref(false)

const list = useDeskModels()
// Until Claude Code's own list is there: the names that always work.
const FALLBACK = ['opus', 'fable', 'sonnet', 'haiku'].map(v => ({ value: v, id: v, label: titleCase(v), effort: null, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], older: false, ultracode: false }))
const models = computed(() => list.value.length ? list.value.filter(m => m.value !== 'default') : FALLBACK)
const running = computed(() => (props.desk.model ?? '').replace(/\[.*\]$/, ''))
const current = computed(() => models.value.find(m => m.id === running.value || m.value === running.value) ?? (list.value.length ? undefined : models.value.find(m => running.value.includes(m.value))))
const defaultId = computed(() => list.value.find(m => m.value === 'default')?.id)
const main = computed(() => models.value.filter(m => !m.older))

const EFFORTS: Record<string, string> = { low: tr('Low'), medium: tr('Medium'), high: tr('High'), xhigh: tr('Extra'), max: tr('Max') }
// A model without effort levels (Haiku 4.5) shows none, though the chat still keeps the last one chosen.
const effort = computed(() => props.desk.effort && current.value?.efforts.length !== 0 ? EFFORTS[props.desk.effort] ?? props.desk.effort : null)
const label = computed(() => current.value?.label ?? modelEffortLabel(running.value, null) ?? tr('Model'))

const modelItem = (m: (typeof models.value)[number], i?: number) => ({
  label: m.label, type: 'checkbox' as const, checked: m === current.value, badge: m.id === defaultId.value ? tr('Default') : undefined,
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
            label: effort.value ? tr('Effort ({effort})', { effort: effort.value }) : tr('Effort'),
            children: [
              [{ type: 'label' as const, label: tr('More effort: more thorough, slower, more tokens'), class: 'font-normal text-muted text-xs' }],
              efforts.map(e => ({ label: EFFORTS[e] ?? e, type: 'checkbox' as const, checked: e === props.desk.effort, badge: e === current.value?.effort ? tr('Default') : undefined, onSelect: () => emit('set', { effort: e }) })),
              ...(props.desk.ultraAvailable
                ? [[{
                    label: 'Ultracode', description: tr('For big coding tasks: Claude plans the work and runs many agents. Uses far more tokens.'), slot: 'ultra' as const,
                    type: 'checkbox' as const, checked: !!props.desk.ultracode, ui: { itemTrailingIcon: 'hidden', itemDescription: 'whitespace-normal max-w-56' },
                    onSelect: (e: Event) => { e.preventDefault(); emit('set', { ultracode: !props.desk.ultracode }) } // the menu stays open: the switch shows Claude's answer
                  }]]
                : [])
            ]
          }]
        : []),
      ...(older.length ? [{ label: tr('More models'), children: [older.map(m => modelItem(m))] }] : [])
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
    <button type="button" class="obs-chat-chip" :title="tr('Model and effort for the next turn')" :aria-label="tr('Model and effort: {model} {effort}', { model: label, effort: [effort, desk.ultracode ? 'Ultracode' : null].filter(Boolean).join(' · ') })">
      <span class="text-highlighted">{{ label }}</span><span v-if="effort">{{ effort }}</span><span v-if="desk.ultracode" class="text-violet-700 dark:text-violet-400">· Ultracode</span>
    </button>
    <template #item-label="{ item }">
      {{ item.label }}<span v-if="(item as any).badge" class="ml-1.5 rounded bg-elevated px-1 py-px text-[10.5px] text-muted">{{ (item as any).badge }}</span>
    </template>
    <template #ultra-trailing>
      <span class="flex h-4 w-7 items-center rounded-full p-0.5 transition-colors" :class="desk.ultracode ? 'bg-violet-600 dark:bg-violet-500' : 'bg-accented'">
        <span class="size-3 rounded-full bg-white transition-transform" :class="desk.ultracode ? 'translate-x-3' : ''" />
      </span>
    </template>
  </UDropdownMenu>
</template>
