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
