<script setup lang="ts">
useHead({ title: `${tr('Projects')} · Crewdeck` })
interface P { id: string, path: string, name: string, folderName: string, color: string | null, colorFrom: 'own' | 'palette' | null, hasPalette: boolean, lastActivityAt: number, sessions: number, working: number, attention: number, tokens: number }
const { data, refresh } = useFetch<P[]>('/api/projects')
const now = useNow()
const live = useLive()
watch(() => live.value.lastUpdateAt, debounce(() => refresh(), 3000))

const editing = ref<string | null>(null)
const draft = ref('')
function edit(p: P) { editing.value = p.id; draft.value = p.name }
async function save(p: P) {
  await $fetch('/api/projects/rename', { method: 'POST', body: { id: p.id, name: draft.value === p.folderName ? null : draft.value } })
  editing.value = null
  refresh()
}
// Colour of the project's name badge on the board. Without one chosen here, a project takes its colour from the
// project colour palette (matched by folder name), else the server gave it a distinct automatic one.
const PRESETS = ['#7ccf00', '#e53935', '#fb8c00', '#f9a825', '#43a047', '#00897b', '#00acc1', '#1e88e5', '#3949ab', '#8e24aa', '#d81b60', '#6d4c41', '#546e7a']
async function setColor(p: P, color: string | null) {
  try {
    await $fetch('/api/projects/color', { method: 'POST', body: { id: p.id, color } })
    refresh()
  } catch (e: any) {
    toast.add({ title: tr('Colour not saved'), description: e?.data?.statusMessage || e?.message, color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
// Projects with something running, something waiting, or activity in the last day show first;
// the rest fold away.
const DAY = 86_400_000
const isBusy = (p: P) => p.working > 0 || p.attention > 0 || now.value - p.lastActivityAt < DAY
const showQuiet = ref(false)
const sort = ref<'activity' | 'tokens' | 'name'>('activity')
const sortItems = [{ value: 'activity', label: tr('Last activity') }, { value: 'tokens', label: tr('Tokens') }, { value: 'name', label: tr('Name') }]
const sorted = computed(() => [...(data.value ?? [])].sort((a, b) => sort.value === 'tokens' ? b.tokens - a.tokens : sort.value === 'name' ? a.name.localeCompare(b.name) : b.lastActivityAt - a.lastActivityAt))
const quiet = computed(() => sorted.value.filter(p => !isBusy(p)))

// Add project: a folder (typed, or chosen in Windows' folder dialog) and an optional title; new folders are allowed first.
const folders = useFolderAccess()
const adding = ref(false)
const add = reactive({ path: '', title: '', busy: false, error: '' })
watch(adding, (v) => { if (v) Object.assign(add, { path: '', title: '', busy: false, error: '' }) })
async function chooseFolder() {
  add.error = ''
  try {
    const p = await folders.pick(add.path || undefined)
    if (p) add.path = p
  } catch (e: any) { add.error = e?.data?.statusMessage || e?.statusMessage || tr('Could not open the folder dialog') }
}
async function addProject() {
  const path = add.path.trim()
  if (!path || add.busy) return
  add.busy = true
  add.error = ''
  try {
    const known = (data.value ?? []).find(p => p.path.toLowerCase() === path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase())
    if (known) {
      if (add.title.trim()) await $fetch('/api/projects/rename', { method: 'POST', body: { id: known.id, name: add.title.trim() } })
    } else if (!(await folders.allow(path, [], add.title.trim() || null))) return
    adding.value = false
    refresh()
  } catch (e: any) {
    add.error = e?.data?.statusMessage || e?.statusMessage || tr('Could not add the folder')
  } finally {
    add.busy = false
  }
}
// Remove from the list: hidden only (sessions and history stay); it comes back when a session works there again.
const toast = useToast()
const newChat = useNewChat()
async function hide(p: P) {
  const name = p.name === p.folderName ? titleCase(p.name) : p.name
  try {
    await $fetch('/api/projects/hide', { method: 'POST', body: { id: p.id } })
    refresh()
    toast.add({
      title: tr('Removed {name} from the list', { name }), description: tr('Its sessions and history are kept. It comes back when a session works in that folder.'),
      icon: 'i-lucide-check',
      actions: [{ label: tr('Undo'), color: 'neutral', variant: 'outline', onClick: async () => { await $fetch('/api/projects/hide', { method: 'DELETE', query: { id: p.id } }); refresh() } }]
    })
  } catch (e: any) {
    toast.add({ title: tr('Not removed'), description: e?.data?.statusMessage || e?.message, color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
const rows = computed(() => (showQuiet.value || quiet.value.length === sorted.value.length ? sorted.value : sorted.value.filter(isBusy)))
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[1200px] mx-auto space-y-4">
    <header class="flex flex-wrap items-center gap-2 min-h-8">
      <h1 class="obs-page-title">{{ tr('Projects') }}</h1>
      <span class="text-xs text-muted tnum">{{ tr('{n} workspace folders', { n: data?.length ?? 0 }) }}</span>
      <label class="ml-auto flex items-center gap-2 text-xs text-muted">{{ tr('Sort') }}
        <USelect v-model="sort" :items="sortItems" size="sm" class="w-36" />
      </label>
      <UButton size="sm" icon="i-lucide-folder-plus" @click="adding = true">{{ tr('Add project') }}</UButton>
    </header>

    <UModal v-model:open="adding" :title="tr('Add project')" :description="tr('A folder Claude Code can work in. It is offered in New Chat.')">
      <template #body>
        <form class="flex flex-col gap-4" @submit.prevent="addProject">
          <UFormField :label="tr('Folder')" required>
            <div class="flex gap-2">
              <UInput v-model="add.path" class="flex-1" placeholder="C:\Projects\my-app" icon="i-lucide-folder" autocomplete="off" autofocus />
              <UButton color="neutral" variant="outline" icon="i-lucide-folder-search" @click="chooseFolder">{{ tr('Choose…') }}</UButton>
            </div>
          </UFormField>
          <UFormField :label="tr('Title')" :hint="tr('Optional')">
            <UInput v-model="add.title" class="w-full" :placeholder="add.path.split(/[\\/]/).filter(Boolean).pop() || tr('Shown instead of the folder name')" maxlength="120" />
          </UFormField>
          <p v-if="add.error" class="text-sm text-red-700 dark:text-red-400" role="alert">{{ add.error }}</p>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="outline" @click="adding = false">{{ tr('Cancel') }}</UButton>
            <UButton type="submit" icon="i-lucide-folder-plus" :loading="add.busy" :disabled="!add.path.trim()">{{ tr('Add project') }}</UButton>
          </div>
        </form>
      </template>
    </UModal>

    <p v-if="data && !data.length" class="obs-card p-10 text-center text-sm text-muted">{{ tr('No projects yet. Add a folder, or they appear when a session first reports.') }}</p>

    <div v-else class="obs-card overflow-hidden">
      <div class="overflow-x-auto">
        <table class="obs-table min-w-[820px]">
          <thead><tr><th>{{ tr('Project') }}</th><th class="!text-right">{{ tr('Working') }}</th><th class="!text-right">{{ tr('Need you') }}</th><th class="!text-right">{{ tr('Sessions') }}</th><th class="!text-right">{{ tr('Tokens') }}</th><th class="!text-right">{{ tr('Last activity') }}</th><th><span class="sr-only">{{ tr('Actions') }}</span></th></tr></thead>
          <tbody>
            <tr v-for="p in rows" :key="p.id" class="group">
              <td class="max-w-[520px]">
                <form v-if="editing === p.id" class="flex gap-1.5" @submit.prevent="save(p)">
                  <UInput v-model="draft" size="sm" autofocus class="flex-1" :aria-label="tr('Display name')" />
                  <UButton size="sm" type="submit" icon="i-lucide-check" :aria-label="tr('Save name')" />
                  <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="tr('Cancel')" @click="editing = null" />
                </form>
                <template v-else>
                  <span v-if="p.color" class="inline-block size-2.5 mr-1.5 rounded-sm align-middle" :style="{ backgroundColor: p.color }" aria-hidden="true" />
                  <NuxtLink :to="{ path: '/project', query: { id: p.id } }" class="font-medium text-highlighted hover:underline">{{ p.name === p.folderName ? titleCase(p.name) : p.name }}</NuxtLink>
                  <div class="text-[11px] font-mono text-dimmed truncate" :title="p.path">{{ p.path }}</div>
                </template>
              </td>
              <td class="text-right tnum" :class="p.working ? 'st-running_tool st-ink font-medium' : 'text-dimmed'">{{ p.working }}</td>
              <td class="text-right tnum" :class="p.attention ? 'st-needs_approval st-ink font-medium' : 'text-dimmed'">{{ p.attention }}</td>
              <td class="text-right tnum">{{ p.sessions }}</td>
              <td class="text-right tnum">{{ formatTokens(p.tokens) }}</td>
              <td class="text-right text-xs text-muted tnum whitespace-nowrap">{{ formatAgo(p.lastActivityAt, now) }}</td>
              <td class="text-right w-36 whitespace-nowrap">
                <template v-if="editing !== p.id">
                  <UButton v-if="p.path !== 'unknown'" size="xs" color="neutral" variant="ghost" icon="i-lucide-square-pen" :aria-label="tr('New chat in {name}', { name: p.name })" :title="tr('New chat in this folder')" @click="newChat = p.path" />
                  <UPopover>
                    <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-palette" :aria-label="tr('Colour of {name}', { name: p.name })" :title="tr('Colour of its name badge on the board')" />
                    <template #content>
                      <div class="p-3 w-60 space-y-2.5">
                        <p class="text-xs text-muted">{{ p.colorFrom === 'palette' ? tr('Badge colour on the board (now: the palette file\'s)') : tr('Badge colour on the board') }}</p>
                        <div class="grid grid-cols-7 gap-1.5">
                          <button
                            v-for="c in PRESETS" :key="c" type="button" class="size-6 rounded-sm border cursor-pointer"
                            :class="p.color === c ? 'ring-2 ring-offset-1 ring-[var(--ui-text-highlighted)] ring-offset-[var(--ui-bg)]' : 'border-black/10 dark:border-white/15'"
                            :style="{ backgroundColor: c }" :aria-label="tr('Use {color}', { color: c })" :aria-pressed="p.color === c" @click="setColor(p, c)"
                          />
                          <label class="size-6 rounded-sm border border-dashed obs-border flex items-center justify-center cursor-pointer text-muted hover:text-highlighted" :title="tr('Any colour')">
                            <UIcon name="i-lucide-plus" class="size-3.5" />
                            <input type="color" class="sr-only" :value="p.color ?? '#7ccf00'" :aria-label="tr('Any colour')" @change="setColor(p, ($event.target as HTMLInputElement).value)">
                          </label>
                        </div>
                        <UButton v-if="p.colorFrom === 'own'" size="xs" color="neutral" variant="outline" block :icon="p.hasPalette ? 'i-lucide-rotate-ccw' : 'i-lucide-shuffle'" @click="setColor(p, null)">{{ p.hasPalette ? tr('Use the palette file\'s colour') : tr('Pick another automatic colour') }}</UButton>
                      </div>
                    </template>
                  </UPopover>
                  <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="tr('Rename {name}', { name: p.name })" :title="tr('Rename')" @click="edit(p)" />
                  <UButton
                    size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="tr('Remove {name} from the list', { name: p.name })" :disabled="p.working > 0"
                    :title="p.working > 0 ? tr('A session is working here: it would come straight back') : tr('Remove from the list (sessions and history are kept)')" @click="hide(p)"
                  />
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="quiet.length && quiet.length !== sorted.length" type="button" class="w-full h-[38px] px-3 border-t obs-border text-left text-xs text-muted hover:text-highlighted inline-flex items-center gap-1.5 cursor-pointer" :aria-expanded="showQuiet" @click="showQuiet = !showQuiet">
        <UIcon :name="showQuiet ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3.5" />{{ showQuiet ? tr('Hide projects with no activity in the last day') : tr('Show {n} projects with no activity in the last day', { n: quiet.length }) }}
      </button>
    </div>
  </div>
</template>
