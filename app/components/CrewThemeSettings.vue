<script setup lang="ts">
// The robot button in the top bar: who acts for main agents and for subagents, the installed themes, the theme list, and adding one
// from a GitHub address or a folder (useCrewThemes). Saved at once.
import { CREW_RANDOM, type CrewTheme } from '#shared/crewTheme'
import { forgiveTheme, themeTrouble } from '~/lib/themeGuard'

const { data, load, choose, remove, install } = useCrewThemes()
const toast = useToast()
const sounds = useCrewSounds()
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
const options = computed(() => [{ label: tr('Robot (built in)'), value: ROBOTS }, { label: tr('Random'), value: CREW_RANDOM }, ...data.value.installed.map(t => ({ label: t.hash ? `${t.name} · ${t.hash}` : t.name, value: t.id }))])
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
  const title = errorText(e, tr('That did not work'))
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
function retry(id: string) { forgiveTheme(id); load().catch(fail) }
/** The badge's hover text: which version this is, and since when it is here. */
const versionTitle = (t: CrewTheme) => [t.commit ? tr('Commit {commit}', { commit: t.commit }) : tr('Made from the files of the folder'), tr('installed {time}', { time: formatDateTime(parseInt(t.version, 36)) })].join(', ')
const again = (t: CrewTheme) => add(t.repo ? { repo: t.repo } : { folder: t.folder! }, t.id)
const used = (id: string) => [data.value.current.captain === id && tr('Main agents'), data.value.current.bolt === id && tr('Subagents')].filter(Boolean).join(' + ')
// Search over both grids, once there is something to search.
const search = ref('')
const searchable = computed(() => data.value.installed.length + data.value.list.filter(t => !t.installed).length > 6)
const found = (...texts: string[]) => texts.join(' ').toLowerCase().includes(search.value.trim().toLowerCase())
const more = computed(() => byStars(data.value.list.filter(t => !t.installed)))
const moreFound = computed(() => more.value.filter(t => found(t.name, t.author, t.description, t.repo)))
const cards = computed<(CrewTheme | null)[]>(() => [...(found(tr('Robot')) ? [null] : []), ...byStars(data.value.installed).filter(t => found(t.name, t.author, t.description, t.repo ?? '', t.hash))])
</script>

<template>
  <div class="space-y-6">
    <section class="space-y-2">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label class="flex items-center gap-2 text-highlighted">{{ tr('Main agents') }} <USelect v-model="captain" :items="options" size="sm" class="w-56" :aria-label="tr('Crew theme of main agents')" /></label>
        <label class="flex items-center gap-2 text-highlighted">{{ tr('Subagents') }} <USelect v-model="bolt" :items="options" size="sm" class="w-56" :aria-label="tr('Crew theme of subagents')" /></label>
        <UInput v-if="searchable" v-model="search" type="search" size="sm" icon="i-lucide-search" class="w-56 sm:ml-auto" :placeholder="tr('Search themes')" :aria-label="tr('Search themes')" />
      </div>
      <p v-if="random" class="text-xs text-muted">{{ tr('Random: every chat and every subagent gets one of the installed themes or the Robot, and keeps it.') }}</p>
      <USwitch :model-value="sounds.on.value" size="sm" :label="tr('Sounds')" :description="tr('When a chat needs approval, finishes or fails. A theme can bring its own.')" @update:model-value="sounds.set" />
    </section>

    <section class="space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <h3 class="flex-1 font-semibold text-highlighted">{{ tr('Installed') }}</h3>
        <label class="flex items-center gap-2 text-xs text-muted">{{ tr('Show as') }} <USelect v-model="shown" :items="STATES.map((s, i) => ({ label: s.label, value: i }))" size="xs" class="w-44" :aria-label="tr('Status shown in the previews')" /></label>
      </div>
      <p v-if="!cards.length" class="text-xs text-muted">{{ tr('No theme matches.') }}</p>
      <ul class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
        <li v-for="t in cards" :key="t?.id ?? ''" class="min-w-0 flex flex-col gap-2 rounded-md border p-3" :class="used(t?.id ?? '') ? 'border-[var(--obs-accent)]' : 'obs-border'">
          <span class="flex items-end justify-center gap-1.5">
            <span class="size-20 rounded-full border-[3px] overflow-hidden" :class="[look.ring, look.fill]"><CrewBot kind="captain" :state="state.captain" :theme="t" /></span>
            <span class="size-12 rounded-full border-[3px] overflow-hidden" :class="[boltLook.ring, boltLook.fill]"><CrewBot kind="bolt" :state="state.bolt" color="#7dd3fc" :theme="t" /></span>
          </span>
          <div class="flex items-center gap-1">
            <span class="min-w-0 flex-1 truncate font-medium text-highlighted" :title="t?.name">{{ t?.name ?? tr('Robot') }}</span>
            <span v-if="t?.hash" class="shrink-0 rounded-md border obs-border px-1.5 font-mono text-[11px] leading-4 text-muted" :title="versionTitle(t!)">{{ t?.hash }}</span>
            <CrewThemeStars v-if="t?.repo && starsOf(t) !== null" :repo="t.repo" :stars="starsOf(t)!" />
          </div>
          <div class="flex-1 space-y-1 text-xs">
            <span v-if="used(t?.id ?? '')" class="inline-block rounded-md px-1.5 py-0.5 text-[11px] bg-[var(--obs-accent-soft)] text-[var(--obs-accent-ink)]">{{ used(t?.id ?? '') }}</span>
            <p v-if="!t" class="text-muted">{{ tr('Come with Crewdeck.') }}</p>
            <template v-else>
              <p v-if="themeTrouble[t.id]" role="alert" class="text-red-700 dark:text-red-400">
                {{ themeTrouble[t.id] === 'stopped' ? tr('It stopped the page twice, so the Robot is shown instead.') : tr('It could not be shown, so the Robot is shown instead.') }}
                <button type="button" class="underline cursor-pointer" @click="retry(t.id)">{{ tr('Try again') }}</button>
              </p>
              <p v-if="t.description" class="text-muted line-clamp-2" :title="t.description">{{ t.description }}</p>
              <p class="truncate text-dimmed">{{ tr('By {author}', { author: t.author }) }} · {{ t.licence }}</p>
              <p class="truncate text-dimmed"><a v-if="t.repo" :href="`https://github.com/${t.repo}/tree/${t.commit}`" target="_blank" rel="noopener noreferrer" class="underline" :title="t.repo">{{ t.repo }}</a><span v-else class="font-mono" :title="t.folder ?? ''">{{ t.folder }}</span></p>
              <details v-if="t.warnings.length" class="text-dimmed"><summary class="cursor-pointer">{{ trn(t.warnings.length, '{n} note for the maker', '{n} notes for the maker') }}</summary><p v-for="w in t.warnings" :key="w">{{ w }}</p></details>
            </template>
          </div>
          <div class="flex items-center gap-1 min-h-6">
            <UButton v-if="data.current.captain !== (t?.id ?? '') || data.current.bolt !== (t?.id ?? '')" size="xs" color="neutral" variant="outline" :loading="busy === `use ${t?.id}`" @click="run(`use ${t?.id}`, () => choose({ captain: t?.id ?? '', bolt: t?.id ?? '' }))">{{ tr('Use for all') }}</UButton>
            <template v-if="t">
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" class="ml-auto" :loading="busy === t.id" :title="t.repo ? tr('Look for a new version. It is added beside this one; you choose which one to use.') : tr('Read the folder again')" :aria-label="tr('Update {name}', { name: t.name })" @click="again(t)" />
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
      <p v-else-if="!moreFound.length" class="text-xs text-muted">{{ tr('No theme matches.') }}</p>
      <ul v-else class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
        <li v-for="t in moreFound" :key="t.id" class="min-w-0 flex flex-col gap-2 rounded-md border obs-border p-3">
          <!-- Shipped with Crewdeck (public/crew-themes): nothing is asked from GitHub for it. -->
          <img :src="`/crew-themes/${t.id}.webp`" alt="" width="600" height="400" loading="lazy" class="w-full h-auto rounded-md bg-elevated">
          <div class="flex items-center gap-1">
            <span class="min-w-0 flex-1 truncate font-medium text-highlighted" :title="t.name">{{ t.name }}</span>
            <span class="shrink-0 rounded-md border obs-border px-1.5 font-mono text-[11px] leading-4 text-muted" :title="tr('Commit {commit}', { commit: t.commit })">{{ t.commit.slice(0, 7) }}</span>
            <CrewThemeStars v-if="starsOf(t) !== null" :repo="t.repo" :stars="starsOf(t)!" />
          </div>
          <div class="flex-1 space-y-1 text-xs">
            <p class="text-muted line-clamp-2" :title="t.description">{{ t.description }}</p>
            <p class="truncate text-dimmed">{{ tr('By {author}', { author: t.author }) }}<template v-if="t.licence"> · {{ t.licence }}</template></p>
            <p class="truncate text-dimmed"><a :href="`https://github.com/${t.repo}/tree/${t.commit}`" target="_blank" rel="noopener noreferrer" class="underline" :title="t.repo">{{ t.repo }}</a></p>
          </div>
          <UButton size="xs" icon="i-lucide-download" class="self-start" :loading="busy === `list ${t.id}`" @click="add({ repo: t.repo }, `list ${t.id}`)">{{ tr('Install') }}</UButton>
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
