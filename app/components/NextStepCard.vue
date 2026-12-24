<script setup lang="ts">
// The "next step" card (Claude Desktop's wrap_up tool, or the next_step tool New Chats get): where the work stands, Claude's question and one-click answers.
// A click sends the button's text as your message, where this session takes replies from here.
defineProps<{ recap?: string, ask?: string, actions: string[], canSend: boolean, sending: boolean }>()
defineEmits<{ pick: [label: string] }>()
</script>

<template>
  <div class="rounded-xl border obs-border px-3.5 py-3 space-y-2.5 text-sm">
    <p v-if="recap" class="text-muted whitespace-pre-wrap break-words">{{ recap }}</p>
    <p v-if="ask" class="font-medium text-highlighted whitespace-pre-wrap break-words">{{ ask }}</p>
    <div v-if="actions.length" class="flex flex-wrap items-center gap-2">
      <UButton
        v-for="(a, i) in actions" :key="i" size="sm" color="neutral" :variant="i ? 'outline' : 'solid'" :disabled="!canSend || sending"
        :title="canSend ? tr('Send “{label}”', { label: a }) : tr('This session takes no replies from here right now: answer in Claude')" @click="$emit('pick', a)"
      >
        {{ a }}<span v-if="!i && canSend" class="ml-1 inline-flex gap-0.5" :title="tr('With the reply box empty')"><UKbd size="sm" value="ctrl" /><UKbd size="sm" value="enter" /></span>
      </UButton>
      <span v-if="!canSend" class="text-xs text-dimmed">{{ tr('Answer in Claude') }}</span>
    </div>
  </div>
</template>
