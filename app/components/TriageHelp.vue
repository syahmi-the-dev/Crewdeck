<script setup lang="ts">
// The Live page's keyboard keys (useTriage): a small button in the toolbar, or the ? key. Esc closes it.
const open = defineModel<boolean>('open', { default: false })
const KEYS = [
  { keys: ['j', 'k'], label: tr('Next / previous session that needs you') },
  { keys: ['enter', 'o'], label: tr('Open its panel') },
  { keys: ['r'], label: tr('Open it with the caret in the reply box') },
  { keys: ['a'], label: tr('Approve once, when the browser can answer') },
  { keys: ['d'], label: tr('Deny, when the browser can answer') },
  { keys: ['escape'], label: tr('Clear the highlight') },
  { keys: ['?'], label: tr('Show or hide these keys') }
]
// Focus doesn't go back to the button on close, so Enter then opens the highlighted session instead of this list.
const content = { align: 'end' as const, onCloseAutoFocus: (e: Event) => e.preventDefault() }
</script>

<template>
  <UPopover v-model:open="open" :content="content">
    <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-keyboard" :aria-label="tr('Keyboard shortcuts')" :title="tr('Keyboard shortcuts (?)')" />
    <template #content>
      <div class="w-80 p-3 text-[13px]">
        <p class="obs-label mb-2">{{ tr('Keys for what needs you') }}</p>
        <dl class="space-y-1.5">
          <div v-for="k in KEYS" :key="k.label" class="flex items-center gap-3">
            <dt class="w-16 shrink-0 flex gap-1"><UKbd v-for="x in k.keys" :key="x" :value="x" size="sm" /></dt>
            <dd class="text-muted">{{ k.label }}</dd>
          </div>
        </dl>
        <p class="mt-3 pt-2.5 border-t obs-border text-xs text-dimmed">{{ tr('Order: needs approval, failed, unresponsive, your turn. Keys pause while you type or a session panel, dialog or menu is open over the board; a question opens its panel to answer.') }}</p>
      </div>
    </template>
  </UPopover>
</template>
