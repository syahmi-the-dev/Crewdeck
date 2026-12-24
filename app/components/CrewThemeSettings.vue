<script setup lang="ts">
// The robot button in the top bar: who acts for main agents and for subagents, the installed themes, the theme list, and adding one
// from a GitHub address or a folder (useCrewThemes). Saved at once.
import { CREW_RANDOM, type CrewTheme } from '#shared/crewTheme'

const { data, load, choose, remove, install } = useCrewThemes()
const toast = useToast()
// Stars come after the rest, and only if GitHub answers.
const stars = ref<Record<string, number>>({})
onMounted(() => {
  load().catch(fail)
  $fetch<Record<string, number>>('/api/crew-themes/stars').then((s) => { stars.value = s }).catch(() => {})
})
const starsOf = (t: { repo: string | null }) => (t.repo ? stars.value[t.repo.toLowerCase()] ?? null : null)
/** Most stars first; the server's order (by name) stays among equals. */
const byStars = <T extends { repo: string | null }>(themes: T[]) => [...themes].sort((a, b) => (starsOf(b) ?? -1) - (starsOf(a) ?? -1))

const ROBOTS = '-' // a select can't have an empty value
const options = computed(() => [{ label: tr('Robots (built in)'), value: ROBOTS }, { label: tr('Random'), value: CREW_RANDOM }, ...data.value.installed.map(t => ({ label: t.name, value: t.id }))])
const random = computed(() => [data.value.current.captain, data.value.current.bolt].includes(CREW_RANDOM))
const pick = (kind: 'captain' | 'bolt') => computed({
  get: () => data.value.current[kind] || ROBOTS,
  set: v => run(`choose ${kind}`, () => choose({ [kind]: v === ROBOTS ? '' : v }))
})
const captain = pick('captain')
const bolt = pick('bolt')

/** What every preview acts out, so a whole theme can be looked through. */
const STATES = [
  { label: tr('Thinking'), captain: 'thinking', bolt: 'thinking' }, { label: tr('Running'), captain: 'running_tool', bolt: 'typing' }, { label: tr('Building'), captain: 'running_tool', bolt: 'hammering' },
  { label: tr('Searching'), captain: 'waiting_subagent', bolt: 'searching' }, { label: tr('Planning'), captain: 'thinking', bolt: 'planning' }, { label: tr('Needs approval'), captain: 'needs_approval', bolt: 'needs_approval' },
  { label: tr('Your turn / Completed'), captain: 'your_turn', bolt: 'completed' }, { label: tr('Failed'), captain: 'failed', bolt: 'failed' }, { label: tr('Unresponsive'), captain: 'unresponsive', bolt: 'failed' },
  { label: tr('Idle / Stopped'), captain: 'idle', bolt: 'stopped' }, { label: tr('Ended'), captain: 'ended', bolt: 'stopped' }
]
const shown = ref(0)
const state = computed(() => STATES[shown.value]!)
const look = computed(() => SESSION_STATUS[state.value.captain as keyof typeof SESSION_STATUS])
const boltLook = computed(() => (state.value.bolt === 'completed' ? AGENT_STATUS.completed : look.value))

const busy = ref('')
const problems = ref<{ title: string, items: string[] } | null>(null)
function fail(e: any) {
  const items: string[] = e?.data?.data?.problems ?? []
  const title = e?.data?.statusMessage || e?.message || tr('That did not work')
  if (items.length) problems.value = { title, items }
  else toast.add({ title, color: 'error', icon: 'i-lucide-circle-alert' })
}
async function run(key: string, work: () => Promise<unknown>) {
  busy.value = key
  problems.value = null
  try { return await work() } catch (e) { fail(e) } finally { busy.value = '' }
}
const address = ref('')
async function add(source: { repo: string } | { folder: string }, key: string) {
  await run(key, async () => {
    const r = await install(source)
    const name = r.themes.installed.find(t => t.id === r.id)?.name
    toast.add({ title: r.unchanged ? tr('{name}: you have the newest version', { name }) : tr('{name} is installed', { name }), icon: 'i-lucide-check', duration: 2500 })
    if ('repo' in source && source.repo === address.value) address.value = ''
  })
}
async function addFolder() {
  await run('folder', async () => {
    const { path } = await $fetch<{ path: string | null }>('/api/folders/pick', { method: 'POST', body: {} })
    if (path) await add({ folder: path }, 'folder')
  })
}
const again = (t: CrewTheme) => add(t.repo ? { repo: t.repo } : { folder: t.folder! }, t.id)
const used = (id: string) => [data.value.current.captain === id && tr('Main agents'), data.value.current.bolt === id && tr('Subagents')].filter(Boolean).join(' + ')
const more = computed(() => byStars(data.value.list.filter(t => !t.installed)))
const cards = computed<(CrewTheme | null)[]>(() => [null, ...byStars(data.value.installed)])
</script>

<template>
  <div class="space-y-6">
    <section class="space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <span class="w-32 text-highlighted">{{ tr('Main agents') }}</span>
        <USelect v-model="captain" :items="options" size="sm" class="w-56" :aria-label="tr('Crew theme of main agents')" />
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <span class="w-32 text-highlighted">{{ tr('Subagents') }}</span>
        <USelect v-model="bolt" :items="options" size="sm" class="w-56" :aria-label="tr('Crew theme of subagents')" />
      </div>
      <p v-if="random" class="text-xs text-muted">{{ tr('Random: every chat and every subagent gets one of the installed themes or the robots, and keeps it.') }}</p>
    </section>

    <section>
      <div class="flex flex-wrap items-center gap-3 pb-2 border-b obs-border">
        <h3 class="flex-1 font-semibold text-highlighted">{{ tr('Installed') }}</h3>
        <label class="flex items-center gap-2 text-xs text-muted">{{ tr('Show as') }} <USelect v-model="shown" :items="STATES.map((s, i) => ({ label: s.label, value: i }))" size="xs" class="w-44" :aria-label="tr('Status shown in the previews')" /></label>
      </div>
      <ul class="divide-y divide-[var(--ui-border-muted)]">
        <li v-for="t in cards" :key="t?.id ?? ''" class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <span class="shrink-0 flex items-end gap-1.5">
            <span class="size-20 rounded-full border-[3px] overflow-hidden" :class="[look.ring, look.fill]"><CrewBot kind="captain" :state="state.captain" :theme="t" /></span>
            <span class="size-12 rounded-full border-[3px] overflow-hidden" :class="[boltLook.ring, boltLook.fill]"><CrewBot kind="bolt" :state="state.bolt" color="#7dd3fc" :theme="t" /></span>
          </span>
          <div class="flex-1 min-w-40">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-highlighted">{{ t?.name ?? tr('Robots') }}</span>
              <template v-if="t"><a v-if="t.repo && starsOf(t) !== null" :href="`https://github.com/${t.repo}`" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted tnum hover:text-highlighted hover:bg-elevated" :title="tr('Stars on GitHub. Click to open the repository.')" :aria-label="trn(starsOf(t)!, '{n} star on GitHub, open the repository', '{n} stars on GitHub, open the repository')"><UIcon name="i-lucide-star" class="size-3.5 text-amber-500" />{{ starsOf(t)!.toLocaleString(dateLocale()) }}</a></template>
              <span v-if="used(t?.id ?? '')" class="rounded-md px-1.5 py-0.5 text-[11px] bg-[var(--obs-accent-soft)] text-[var(--obs-accent-ink)]">{{ used(t?.id ?? '') }}</span>
            </div>
            <p v-if="!t" class="text-xs text-muted">{{ tr('Come with Crewdeck.') }}</p>
            <template v-else>
              <p v-if="t.description" class="text-xs text-muted">{{ t.description }}</p>
              <p class="text-xs text-dimmed">
                {{ tr('By {author}', { author: t.author }) }} · {{ t.licence }} ·
                <a v-if="t.repo" :href="`https://github.com/${t.repo}/tree/${t.commit}`" target="_blank" rel="noopener noreferrer" class="underline">{{ t.repo }}</a><span v-else class="font-mono" :title="t.folder ?? ''">{{ t.folder }}</span>
              </p>
              <details v-if="t.warnings.length" class="text-xs text-dimmed"><summary class="cursor-pointer">{{ trn(t.warnings.length, '{n} note for the maker', '{n} notes for the maker') }}</summary><p v-for="w in t.warnings" :key="w">{{ w }}</p></details>
            </template>
          </div>
          <div class="flex items-center gap-1">
            <UButton v-if="data.current.captain !== (t?.id ?? '') || data.current.bolt !== (t?.id ?? '')" size="xs" color="neutral" variant="outline" :loading="busy === `use ${t?.id}`" @click="run(`use ${t?.id}`, () => choose({ captain: t?.id ?? '', bolt: t?.id ?? '' }))">{{ tr('Use for all') }}</UButton>
            <template v-if="t">
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="busy === t.id" :title="t.repo ? tr('Look for a new version. A broken one is not installed.') : tr('Read the folder again')" :aria-label="tr('Update {name}', { name: t.name })" @click="again(t)" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" :loading="busy === `remove ${t.id}`" :title="tr('Remove from Crewdeck (its GitHub page or folder stays)')" :aria-label="tr('Remove {name}', { name: t.name })" @click="run(`remove ${t.id}`, () => remove(t.id))" />
            </template>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="problems" role="alert" class="rounded-md border border-red-500/50 p-3 text-xs space-y-1">
      <p class="font-semibold text-red-700 dark:text-red-400">{{ problems.title }}</p>
      <ul class="list-disc pl-4 text-toned"><li v-for="p in problems.items" :key="p" class="break-words">{{ p }}</li></ul>
    </section>

    <section class="space-y-2">
      <h3 class="font-semibold text-highlighted">{{ tr('Theme list') }}</h3>
      <p v-if="!more.length" class="text-xs text-muted">{{ data.list.length ? tr('You have every theme of the list.') : tr('No themes in the list yet.') }}</p>
      <ul v-else class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
        <li v-for="t in more" :key="t.id" class="flex items-center gap-3 px-3 py-2">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2"><span class="text-highlighted font-medium">{{ t.name }}</span><a v-if="t.repo && starsOf(t) !== null" :href="`https://github.com/${t.repo}`" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted tnum hover:text-highlighted hover:bg-elevated" :title="tr('Stars on GitHub. Click to open the repository.')" :aria-label="trn(starsOf(t)!, '{n} star on GitHub, open the repository', '{n} stars on GitHub, open the repository')"><UIcon name="i-lucide-star" class="size-3.5 text-amber-500" />{{ starsOf(t)!.toLocaleString(dateLocale()) }}</a></div>
            <div class="text-xs text-muted">{{ t.description }}</div>
            <div class="text-xs text-dimmed">{{ tr('By {author}', { author: t.author }) }}<template v-if="t.licence"> · {{ t.licence }}</template> · <a :href="`https://github.com/${t.repo}/tree/${t.commit}`" target="_blank" rel="noopener noreferrer" class="underline">{{ t.repo }}</a></div>
          </div>
          <UButton size="xs" icon="i-lucide-download" :loading="busy === `list ${t.id}`" @click="add({ repo: t.repo }, `list ${t.id}`)">{{ tr('Install') }}</UButton>
        </li>
      </ul>
    </section>

    <section class="space-y-2">
      <h3 class="font-semibold text-highlighted">{{ tr('Add another one') }}</h3>
      <form class="flex flex-wrap items-center gap-2" @submit.prevent="add({ repo: address }, 'address')">
        <UInput v-model="address" size="sm" class="flex-1 min-w-56" placeholder="https://github.com/owner/crewdeck-theme-name" :aria-label="tr('GitHub address of a Crew theme')" />
        <UButton type="submit" size="sm" color="neutral" variant="outline" icon="i-lucide-download" :disabled="!address.trim()" :loading="busy === 'address'">{{ tr('Install') }}</UButton>
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-folder-open" :loading="busy === 'folder'" @click="addFolder">{{ tr('From a folder…') }}</UButton>
      </form>
      <p class="text-xs text-dimmed">{{ tr('A theme is a 3D character with animations. It is checked first, and nothing in it can run. Crewdeck contacts GitHub only for the stars when you open this window, and when you click Install or Update.') }}</p>
    </section>
  </div>
</template>
