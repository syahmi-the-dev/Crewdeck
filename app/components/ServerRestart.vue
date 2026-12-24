<script setup lang="ts">
// Settings → General → "Rebuild and restart" (server/utils/restart.ts): builds beside the running app, then the
// launcher swaps the build in and restarts the server (~2 s offline). New Chats keep running on the chat host.
// When the server is back, this page reloads to load the new build.
interface R { available: boolean, hostChats: boolean, state: 'idle' | 'building' | 'restarting' | 'failed', since: number, error: string | null, log: string }
const r = ref<R | null>(null)
const showLog = ref(false)
const now = useNow()
let timer: ReturnType<typeof setTimeout> | null = null
let wentDown = false
async function poll() {
  try {
    r.value = await $fetch<R>('/api/server/restart')
    // The old server answered "restarting", went away, and a new one answers: load the new build.
    if (wentDown) return location.reload()
  } catch {
    if (r.value?.state === 'restarting' || r.value?.state === 'building') wentDown = true
  }
  if (r.value?.state === 'building' || r.value?.state === 'restarting' || wentDown) timer = setTimeout(poll, 1500)
}
onMounted(poll)
onBeforeUnmount(() => { if (timer) clearTimeout(timer) })
async function start() {
  try {
    r.value = await $fetch<R>('/api/server/restart', { method: 'POST' })
    if (timer) clearTimeout(timer)
    timer = setTimeout(poll, 1500)
  } catch (e: any) {
    r.value = { ...(r.value as R), state: 'failed', error: e?.data?.statusMessage || e?.message }
  }
}
const busy = computed(() => r.value?.state === 'building' || r.value?.state === 'restarting' || wentDown)
</script>

<template>
  <div v-if="r?.available" class="flex flex-wrap items-start gap-3">
    <span class="w-44 text-highlighted pt-1">Server</span>
    <div class="flex-1 min-w-0 space-y-1.5">
      <div class="flex flex-wrap items-center gap-2">
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="busy" :disabled="busy" @click="start">Rebuild and restart</UButton>
        <span v-if="r.state === 'building'" class="text-xs text-muted">Building beside the running app… {{ Math.round((now - r.since) / 1000) }} s (about a minute)</span>
        <span v-else-if="r.state === 'restarting' || wentDown" class="text-xs text-muted">Restarting · this page reloads when it is back</span>
        <span v-else-if="r.state === 'failed'" class="text-xs text-error">{{ r.error }}</span>
      </div>
      <p class="text-xs text-dimmed">
        For a code change: builds the new version while this one keeps running, then swaps it in (about 2 s offline).
        <template v-if="r.hostChats">New Chats keep running.</template>
        <template v-else>New Chats started here end with the restart.</template>
      </p>
      <template v-if="r.state === 'failed' && r.log">
        <button type="button" class="text-xs underline text-muted hover:text-highlighted cursor-pointer" @click="showLog = !showLog">{{ showLog ? 'Hide' : 'Show' }} the build output</button>
        <pre v-if="showLog" class="max-h-48 overflow-auto rounded-md bg-elevated p-2 text-[11px] whitespace-pre-wrap">{{ r.log }}</pre>
      </template>
    </div>
  </div>
</template>
