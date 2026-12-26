<script setup lang="ts">
// Settings → General: Updates (server/utils/update.ts) and "Rebuild and restart" (server/utils/restart.ts). Both build
// beside the running app, then the launcher swaps the build in and restarts the server (~2 s offline). New Chats keep
// running on the chat host. UpdateButton.vue (navbar) polls the state and reloads the page when the server is back.
// A release bundle (ADR 0041) updates from GitHub releases and has no source to rebuild: that row is not shown.
import type { ServerState } from '#shared/types'

const r = useServerState()
const showLog = ref(false)
const checking = ref(false)
const now = useNow()
const busy = computed(() => r.value?.state === 'building' || r.value?.state === 'restarting')
async function start(kind: ServerState['kind']) {
  showLog.value = false
  try {
    r.value = await $fetch<ServerState>(kind === 'update' ? '/api/server/update' : '/api/server/restart', { method: 'POST', body: kind === 'update' ? { commit: r.value?.update.target } : undefined })
  } catch (e: any) {
    if (r.value) r.value = { ...r.value, kind, state: 'failed', log: '', error: errorText(e) }
  }
}
async function check() {
  checking.value = true
  try {
    r.value = await $fetch<ServerState>('/api/server/update-check', { method: 'POST' })
  } catch (e: any) {
    if (r.value) r.value.update.error = errorText(e)
  } finally {
    checking.value = false
  }
}
const updateLine = computed(() => {
  const u = r.value?.update
  if (!u) return ''
  const n = u.commits.length
  if (n) return n === 50 ? tr('50 or more new changes') : trn(n, '{n} new change', '{n} new changes')
  if (u.blocked || u.error) return ''
  return u.checkedAt ? tr('Up to date · checked {ago}', { ago: formatAgo(u.checkedAt, now.value) }) : tr('Not checked yet')
})
</script>

<template>
  <template v-if="r?.available">
    <div class="flex flex-wrap items-start gap-3">
      <span class="w-44 text-highlighted pt-1">{{ tr('Updates') }}</span>
      <div class="flex-1 min-w-0 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2">
          <UButton v-if="r.update.commits.length && !r.update.blocked" size="sm" icon="i-lucide-download" :loading="busy && r.kind === 'update'" :disabled="busy" @click="start('update')">{{ tr('Update') }}</UButton>
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-search" :loading="checking" :disabled="busy || checking" @click="check">{{ tr('Check now') }}</UButton>
        </div>
        <p v-if="r.updated" class="text-xs text-success">{{ tr('Updated from {from} to {to}.', { from: r.updated.from, to: r.updated.to }) }}</p>
        <p v-if="updateLine" class="text-xs text-muted">{{ updateLine }}</p>
        <p v-if="r.relaunch && !busy" class="text-xs text-warning">{{ tr('Close Crewdeck and open it again to load its new launcher. That ends running New Chats.') }}</p>
        <p v-if="r.reinstall && !busy" class="text-xs text-warning">{{ tr('The Claude Code hook on this computer is from another version, so sessions may be shown wrongly. Close Crewdeck, then run {file} in its folder.', { file: r.reinstall }) }}</p>
        <p v-if="r.update.blocked" class="text-xs text-warning">{{ trServer(r.update.blocked) }}</p>
        <p v-if="r.update.error" class="text-xs text-error">{{ trServer(r.update.error) }}</p>
        <ul v-if="r.update.commits.length" class="max-h-40 overflow-auto rounded-md bg-elevated p-2 text-xs space-y-1" tabindex="0" :aria-label="tr('New changes')">
          <li v-for="c in r.update.commits" :key="c.short" class="break-words" :title="`${c.short} · ${formatDateTime(c.date)}`">{{ c.subject }}</li>
        </ul>
        <p v-if="r.bundle" class="text-xs text-dimmed">{{ tr('Update downloads the new version from GitHub, checks it and puts it in place while this one keeps running, then restarts (about 2 s offline). If a step fails, the old version stays.') }}</p>
        <p v-else class="text-xs text-dimmed">{{ tr('Update gets the new version and builds it while this one keeps running, then restarts (about 2 s offline). If a step fails, the old version stays.') }}</p>
      </div>
    </div>
    <div v-if="!r.bundle" class="flex flex-wrap items-start gap-3">
      <span class="w-44 text-highlighted pt-1">{{ tr('Server') }}</span>
      <div class="flex-1 min-w-0 space-y-1.5">
        <div>
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="busy && r.kind === 'rebuild'" :disabled="busy" @click="start('rebuild')">{{ tr('Rebuild and restart') }}</UButton>
        </div>
        <p class="text-xs text-dimmed">
          {{ tr('For a code change of your own: builds beside the running app, then swaps it in (about 2 s offline).') }}
          <template v-if="r.hostChats">{{ tr('New Chats keep running.') }}</template>
          <template v-else>{{ tr('New Chats started here end with the restart.') }}</template>
        </p>
      </div>
    </div>
    <div v-if="r.state !== 'idle'" class="space-y-1.5" role="status">
      <p v-if="r.state === 'building'" class="text-xs text-muted">{{ r.kind === 'update' ? tr('Updating beside the running app… {n} s (one to a few minutes)', { n: Math.max(0, Math.round((now - r.since) / 1000)) }) : tr('Building beside the running app… {n} s (about a minute)', { n: Math.max(0, Math.round((now - r.since) / 1000)) }) }}</p>
      <p v-else-if="r.state === 'restarting'" class="text-xs text-muted">{{ tr('Restarting · this page reloads when it is back') }}</p>
      <p v-else class="text-xs text-error">{{ trServer(r.error ?? '') }}</p>
      <template v-if="r.state === 'failed' && r.log">
        <button type="button" class="text-xs underline text-muted hover:text-highlighted cursor-pointer" @click="showLog = !showLog">{{ showLog ? tr('Hide the output') : tr('Show the output') }}</button>
        <pre v-if="showLog" class="max-h-48 overflow-auto rounded-md bg-elevated p-2 text-[11px] whitespace-pre-wrap">{{ r.log }}</pre>
      </template>
    </div>
  </template>
</template>
