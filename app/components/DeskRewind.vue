<script setup lang="ts">
// Rewind a New Chat to just before one of your messages, like Esc Esc / /rewind in Claude Code: restore the files
// Claude changed since (Write/Edit; not shell commands), fork the conversation there, or both. The message goes back
// into the reply box. POST /api/desk/:id/rewind (dry run first, to list the files).
const props = defineProps<{ sessionId: string }>()
const emit = defineEmits<{ done: [id: string, text: string] }>()

interface Plan { canRewind: boolean, error: string | null, filesChanged: string[], insertions: number, deletions: number, text: string, first: boolean }
const open = ref(false)
const ts = ref(0)
const plan = ref<Plan | null>(null)
const error = ref('')
const busy = ref(false)
const files = ref(true)
const conversation = ref(true)
const toast = useToast()
const post = (body: Record<string, unknown>) => $fetch<any>(`/api/desk/${props.sessionId}/rewind`, { method: 'POST', body: { ts: ts.value, ...body } })

async function show(at: number) {
  ts.value = at
  plan.value = null
  error.value = ''
  open.value = true
  try {
    plan.value = await post({ dryRun: true })
    files.value = plan.value!.canRewind && plan.value!.filesChanged.length > 0
    conversation.value = true
  } catch (e: any) { error.value = e?.data?.statusMessage || e?.message || tr('Could not check') }
}
const canFiles = computed(() => !!plan.value?.canRewind && plan.value.filesChanged.length > 0)
async function go() {
  if (!files.value && !conversation.value) return
  busy.value = true
  error.value = ''
  try {
    const r = await post({ files: files.value && canFiles.value, conversation: conversation.value })
    open.value = false
    toast.add({ title: tr('Rewound'), description: [r.files ? trn(r.files.changed, '{n} file restored', '{n} files restored') : null, conversation.value ? tr('conversation forked before that message') : null].filter(Boolean).join(' · '), icon: 'i-lucide-undo-2' })
    emit('done', r.id, r.text)
  } catch (e: any) { error.value = e?.data?.statusMessage || e?.message || tr('Rewind failed') } finally { busy.value = false }
}
const short = (p: string) => p.split('/').slice(-3).join('/')
defineExpose({ show })
</script>

<template>
  <UModal v-model:open="open" :title="tr('Rewind to before this message')" :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <div class="space-y-3 text-sm">
        <p v-if="plan" class="rounded-md bg-elevated px-3 py-2 text-highlighted whitespace-pre-wrap line-clamp-4">&gt; {{ plan.text }}</p>
        <p v-if="!plan && !error" class="text-muted">{{ tr('Checking what changed since…') }}</p>
        <template v-if="plan">
          <label class="flex items-start gap-2" :class="canFiles ? 'cursor-pointer' : 'opacity-60'">
            <UCheckbox v-model="files" :disabled="!canFiles" class="mt-0.5" />
            <span>
              <span class="text-highlighted">{{ tr('Restore code') }}</span>
              <span v-if="canFiles" class="text-muted"> · {{ trn(plan.filesChanged.length, '{n} file, +{added} −{removed}', '{n} files, +{added} −{removed}', { added: plan.insertions, removed: plan.deletions }) }}</span>
              <span v-else class="block text-xs text-muted">{{ plan.error || (plan.canRewind ? tr('Claude changed no files after this message.') : tr('No checkpoint for this message (chats started before rewind existed have none).')) }}</span>
              <ul v-if="canFiles" class="mt-1 text-xs font-mono text-dimmed max-h-32 overflow-auto">
                <li v-for="f in plan.filesChanged" :key="f" :title="f">{{ short(f) }}</li>
              </ul>
            </span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer">
            <UCheckbox v-model="conversation" class="mt-0.5" />
            <span>
              <span class="text-highlighted">{{ tr('Rewind the conversation') }}</span>
              <span class="block text-xs text-muted">{{ plan.first ? tr('A fresh chat in the same folder; this one ends. The message goes back into the reply box.') : tr('A new chat that keeps everything before this message; this one ends. The message goes back into the reply box.') }}</span>
            </span>
          </label>
          <p class="text-xs text-dimmed">{{ tr('Only changes made with Claude\'s file tools are restored; files a shell command changed stay as they are.') }}</p>
        </template>
        <p v-if="error" class="text-red-600 dark:text-red-400">{{ error }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="tr('Cancel')" @click="open = false" />
        <UButton icon="i-lucide-undo-2" :label="tr('Rewind')" :loading="busy" :disabled="!plan || (!(files && canFiles) && !conversation)" @click="go" />
      </div>
    </template>
  </UModal>
</template>
