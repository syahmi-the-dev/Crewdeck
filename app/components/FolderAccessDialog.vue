<script setup lang="ts">
// "Allow Claude Code to work in this folder?", asked once per new folder (useFolderAccess). Mounted once in the layout.
const { pending } = useFolderAccess()
const open = computed({
  get: () => !!pending.value,
  set: (v) => { if (!v) answer(false) }
})
function answer(ok: boolean) {
  pending.value?.resolve(ok)
  pending.value = null
}
</script>

<template>
  <!-- z-60: it opens over other dialogs (Projects → Add project), whose portals come later in the page than this one. -->
  <UModal v-model:open="open" :title="tr('Allow Claude Code to work in this folder?')" :ui="{ overlay: 'z-60', content: 'z-60 sm:max-w-lg' }">
    <template #body>
      <div class="space-y-3 text-sm">
        <p class="font-mono text-xs break-all rounded-md bg-elevated px-3 py-2 text-highlighted">{{ pending?.path }}</p>
        <p class="text-muted">{{ tr('Claude Code will be able to read the files here, change them and run commands in this folder, as your permission mode allows. Only allow folders you trust: files in them can contain instructions Claude may follow.') }}</p>
        <p class="text-muted">{{ tr('The folder is then added to Projects and offered in New Chat.') }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="outline" @click="answer(false)">{{ tr('Cancel') }}</UButton>
        <UButton icon="i-lucide-folder-check" autofocus @click="answer(true)">{{ tr('Allow') }}</UButton>
      </div>
    </template>
  </UModal>
</template>
