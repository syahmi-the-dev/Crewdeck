import type { DeskModel } from '#shared/types'

/** Model picker labels with their version ("Opus 5.5") and the effort each runs at by default, as Claude Code
 *  lists them (`/api/desk/models`, asked once per page load). Until the answer comes, or if it fails, the bare alias
 *  names are shown. */
export function useDeskModels() {
  const list = useState<DeskModel[]>('desk-models', () => [])
  const asked = useState('desk-models-asked', () => false)
  if (import.meta.client && !asked.value) {
    asked.value = true
    $fetch<DeskModel[]>('/api/desk/models').then((r) => { list.value = r }).catch(() => { asked.value = false })
  }
  return list
}

/** The models to pick from (older ones left out). */
export function useModelItems() {
  const models = useDeskModels()
  return computed(() => models.value.length
    ? models.value.filter(m => !m.older).map(m => ({ label: m.label, value: m.value }))
    : [{ label: tr('Default model'), value: 'default' }, { label: 'Opus', value: 'opus' }, { label: 'Sonnet', value: 'sonnet' }, { label: 'Haiku', value: 'haiku' }, { label: 'Fable', value: 'fable' }])
}
/** The efforts to pick from. "Default effort (High)": what Claude Code runs that model at when no effort is given (its settings). */
export function useEffortItems(model: () => string) {
  const models = useDeskModels()
  const levels = [
    { label: tr('Low'), value: 'low' }, { label: tr('Medium'), value: 'medium' },
    { label: tr('High'), value: 'high' }, { label: tr('Extra high'), value: 'xhigh' }, { label: tr('Max'), value: 'max' }
  ]
  return computed(() => {
    const def = levels.find(e => e.value === models.value.find(m => m.value === model())?.effort)?.label
    return [{ label: def ? tr('Default effort ({effort})', { effort: def }) : tr('Default effort'), value: 'default' }, ...levels]
  })
}
