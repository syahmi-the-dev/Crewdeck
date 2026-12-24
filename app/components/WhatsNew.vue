<script setup lang="ts">
// "What's new" (CHANGELOG.md, built into the page): opened from Settings → General. After an update a message offers it
// once: the last version seen is kept in this browser, and a first start says nothing.
import { version } from '~~/package.json'

const open = useWhatsNewOpen()
const toast = useToast()
const text = ref('')
watch(open, async (v) => {
  if (v) text.value ||= (await import('~~/CHANGELOG.md?raw')).default.replace(/^[\s\S]*?(?=^## )/m, '')
})
const KEY = 'observer:seen-version'
const seen = localStorage.getItem(KEY)
// Before 0.2.0 nothing was kept: any other setting of Crewdeck in this browser means it was used before.
const usedBefore = Object.keys(localStorage).some(k => k.startsWith('observer:'))
onMounted(() => {
  if (seen === version) return
  localStorage.setItem(KEY, version)
  if (seen || usedBefore) toast.add({ title: tr('Crewdeck is now version {version}', { version }), icon: 'i-lucide-sparkles', duration: 15_000, actions: [{ label: tr("What's new"), color: 'neutral', variant: 'outline', onClick: () => { open.value = true } }] })
})
</script>

<template>
  <UModal v-model:open="open" :title="tr('What\'s new')" :description="tr('Version {version}', { version })" :ui="{ overlay: 'z-60', content: 'z-60 sm:max-w-2xl bg-[var(--obs-surface)]' }">
    <template #body><Markdown :text="text" class="-mt-5 text-sm" /></template>
  </UModal>
</template>
