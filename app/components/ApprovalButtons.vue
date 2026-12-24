<script setup lang="ts">
// Compact Approve / Deny for a request whose hook is still waiting (Settings → Approve from the browser).
// A question (AskUserQuestion) can't be answered with a yes/no, and a request that is more than its one line can't be
// approved from a list: both open the full prompt instead.
import type { OpenApproval } from '#shared/types'

const props = defineProps<{ approval: OpenApproval, sessionId: string, size?: 'xs' | 'sm' }>()
const now = useNow()
const live = useLive()
const toast = useToast()
const { open } = useInspector()
const busy = ref<'allow' | 'deny' | null>(null)
const left = computed(() => props.approval.until ? Math.max(0, Math.ceil((props.approval.until - now.value - (live.value.serverOffset ?? 0)) / 1000)) : 0)
// The next request can take this one's place under the pointer: a click only counts once it has been there a moment.
const settled = ref(false)
watch(() => props.approval.id, (_, __, stop) => {
  settled.value = false
  const t = setTimeout(() => { settled.value = true }, 600)
  stop(() => clearTimeout(t))
}, { immediate: true })
const isQuestion = computed(() => props.approval.toolName === 'AskUserQuestion')

async function decide(behavior: 'allow' | 'deny') {
  busy.value = behavior
  try {
    await $fetch(`/api/approvals/${props.approval.id}/decide`, { method: 'POST', body: { behavior, seen: props.approval.quick } })
    toast.add({ title: behavior === 'allow' ? tr('Approved') : tr('Denied'), description: tr('Sent to Claude Code.'), icon: behavior === 'allow' ? 'i-lucide-check' : 'i-lucide-ban', duration: 1800 })
  } catch (err: any) {
    toast.add({ title: tr('Not sent'), description: err?.data?.statusMessage ?? err?.statusMessage ?? tr('The request is no longer waiting. Answer it in Claude Code.'), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div v-if="left > 0" class="flex flex-wrap items-center gap-1.5 min-w-0" @click.stop>
    <code v-if="approval.quick" class="basis-full text-xs font-mono text-highlighted break-all">{{ approval.summary }}</code>
    <UButton v-if="isQuestion" :size="size ?? 'xs'" color="primary" icon="i-lucide-message-circle-question" @click="open(sessionId)">{{ tr('Answer') }}</UButton>
    <template v-else>
      <UButton v-if="approval.quick" :size="size ?? 'xs'" color="success" icon="i-lucide-check" :loading="busy === 'allow'" :disabled="!!busy || !settled" @click="decide('allow')">{{ tr('Approve once') }}</UButton>
      <UButton v-else :size="size ?? 'xs'" color="primary" icon="i-lucide-scan-eye" :title="tr('There is more to this request than fits here')" @click="open(sessionId)">{{ tr('Review') }}</UButton>
      <UButton :size="size ?? 'xs'" color="error" variant="outline" icon="i-lucide-ban" :loading="busy === 'deny'" :disabled="!!busy || !settled" @click="decide('deny')">{{ tr('Deny') }}</UButton>
    </template>
    <span class="text-[11px] text-dimmed tnum" :title="tr('After this the request is left to the prompt in Claude Code')">{{ tr('{n}s', { n: left }) }}</span>
  </div>
</template>
