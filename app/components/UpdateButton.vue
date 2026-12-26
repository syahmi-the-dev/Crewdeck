<script setup lang="ts">
// Navbar: shows only when Crewdeck itself needs you: a newer version is online, one is being installed, it is in and
// the page or the app must be opened again, or the install file must run again. Always mounted, so it also polls the server's state for Settings → General
// (ServerRestart.vue): once a minute, every 1.5 s while the server builds or restarts.
import type { ServerState } from '#shared/types'

const r = useServerState()
const settingsOpen = useSettingsOpen()
const route = useRoute()
const newBuild = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null
let startedAt = 0
const busy = computed(() => r.value?.state === 'building' || r.value?.state === 'restarting')
async function poll() {
  if (timer) clearTimeout(timer)
  try {
    r.value = await $fetch<ServerState>('/api/server/restart')
    // A new server answers (the restart can be too short to notice). Reload by itself only from Settings: elsewhere you
    // may be typing.
    startedAt ||= r.value.startedAt
    if (r.value.startedAt !== startedAt) {
      if (settingsOpen.value || route.path === '/settings') return location.reload()
      newBuild.value = true
    }
  } catch {} // restarting: ask again
  timer = setTimeout(poll, busy.value ? 1500 : 60_000)
}
onMounted(poll)
onBeforeUnmount(() => { if (timer) clearTimeout(timer) })
watch(busy, (v) => { if (v) { if (timer) clearTimeout(timer); timer = setTimeout(poll, 1500) } })

// After an update (by a click or by itself): once, until opened. Kept per browser.
const SEEN = 'crewdeck-updated-seen'
const seen = ref(import.meta.client ? localStorage.getItem(SEEN) : null)
const show = computed(() => {
  const up = r.value?.updated
  if (up && seen.value !== up.to && !newBuild.value && !busy.value) {
    return { label: tr('Updated to {version}', { version: up.to }), title: tr('Crewdeck was updated from {from} to {to}: see what changed', { from: up.from, to: up.to }), click: () => { localStorage.setItem(SEEN, up.to); seen.value = up.to; settingsOpen.value = true } }
  }
  if (newBuild.value) return { label: tr('Reload'), title: tr('Crewdeck was restarted with a new build: reload this page'), click: () => location.reload() }
  const open = () => { settingsOpen.value = true }
  if (busy.value) return { label: r.value!.kind === 'update' ? tr('Updating…') : tr('Rebuilding…'), title: tr('Show the progress'), click: open }
  if (r.value?.update.commits.length && !r.value.update.blocked) return { label: tr('Update'), title: tr('A newer Crewdeck is available: see what changed'), click: open }
  if (r.value?.available && r.value.relaunch) return { label: tr('Reopen to finish'), title: tr('Close Crewdeck and open it again to finish the update'), click: open }
  if (r.value?.available && r.value.reinstall) return { label: tr('Run {file} again', { file: r.value.reinstall }), title: tr('The Claude Code hook is from another version: see what to do'), click: open }
  return null
})
</script>

<template>
  <UButton v-if="show" icon="i-lucide-download" size="sm" color="primary" variant="soft" :loading="busy" :title="show.title" @click="show.click">{{ show.label }}</UButton>
</template>
