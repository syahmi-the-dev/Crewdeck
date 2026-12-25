<script setup lang="ts">
// Remote Control for a running New Chat, like /remote-control in Claude Code: the same session also shows in the
// Claude app on the phone and on claude.ai, where it can be followed, answered and approved. The first answer wins
// (an approval answered there closes here as "elsewhere"). Opened from the message box's + menu, its badge or /remote-control. Off again here, or it ends with the chat's process.
const props = defineProps<{ sessionId: string, url: string | null, lost?: 'dropped' | 'elsewhere' | 'policy' | null }>()
const open = ref(false)
const busy = ref(false)
const error = ref('')
const toast = useToast()

async function toggle(on: boolean) {
  error.value = ''
  busy.value = true
  if (on) open.value = true
  try {
    await $fetch(`/api/desk/${props.sessionId}/remote`, { method: 'POST', body: { enabled: on } })
  } catch (e: any) {
    error.value = errorText(e, tr('Claude Code did not answer'))
    open.value = true
  } finally {
    busy.value = false
  }
}
async function copy() {
  if (!props.url) return
  await navigator.clipboard.writeText(props.url).catch(() => {})
  toast.add({ title: tr('Link copied'), icon: 'i-lucide-check', duration: 1500 })
}
defineExpose({ toggle, show: () => { open.value = true } })
</script>

<template>
  <UPopover v-model:open="open" :content="{ side: 'top', align: 'start' }" :ui="{ content: 'rounded-xl' }">
    <template #anchor><span class="absolute left-0 top-0" aria-hidden="true" /></template>
    <template #content>
      <div class="w-80 text-[13px]">
        <div class="obs-panel-head !min-h-9 px-3">
          <span class="obs-panel-title">{{ tr('Remote Control') }}</span>
          <USwitch class="ml-auto" :model-value="!!url || !!lost" :loading="busy" :disabled="busy" size="xs" :aria-label="tr('Remote Control on or off')" @update:model-value="(v: boolean) => toggle(v)" />
        </div>
        <div class="px-3 py-2 space-y-2">
          <p v-if="error" class="text-xs text-red-600 dark:text-red-400">{{ error }}</p>
          <template v-if="url">
            <p class="text-muted">{{ tr('This chat is open in the Claude app and on claude.ai: follow it, reply and approve there. Whichever side answers first wins.') }}</p>
            <div class="flex items-center gap-1">
              <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-external-link" :to="url" target="_blank" rel="noopener noreferrer" :label="tr('Open on claude.ai')" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" :aria-label="tr('Copy the link')" :title="tr('Copy the link')" @click="copy" />
            </div>
          </template>
          <p v-else-if="busy" class="text-muted">{{ tr('Connecting to claude.ai…') }}</p>
          <template v-else-if="lost">
            <p class="text-highlighted">{{ tr('Disconnected') }}</p>
            <p v-if="lost === 'elsewhere'" class="text-muted">{{ tr('This session was ended or taken over in the Claude app or by another program. The chat here goes on.') }}</p>
            <p v-else-if="lost === 'policy'" class="text-muted">{{ tr('Your account or organization does not allow Remote Control now. The chat here goes on.') }}</p>
            <p v-else class="text-muted">{{ tr('Claude Code lost the connection to claude.ai. The chat here goes on, but the Claude app can’t reach it.') }}</p>
            <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="tr('Reconnect')" @click="toggle(true)" />
          </template>
          <p v-else class="text-muted">{{ tr('Same as /remote-control in Claude Code: this chat also shows in the Claude app on your phone and on claude.ai, as the same session. Its conversation goes to your claude.ai account while it is on.') }}</p>
        </div>
      </div>
    </template>
  </UPopover>
</template>
