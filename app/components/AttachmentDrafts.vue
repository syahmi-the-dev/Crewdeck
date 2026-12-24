<script setup lang="ts">
// Files picked for a reply or a New chat's first message, before it is sent: images and videos as small thumbnails, other files as chips. A click
// opens a viewer (image, video with controls, PDF) with previous / next, all from the browser's own copy of the file
// (object URLs, revoked when the file is removed); nothing is uploaded until Send.
const props = defineProps<{ files: File[] }>()
const emit = defineEmits<{ remove: [index: number] }>()

type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'file'
const kindOf = (f: File): Kind => f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio'
  : f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? 'pdf' : 'file'
const ICON: Record<Kind, string> = { image: 'i-lucide-image', video: 'i-lucide-video', audio: 'i-lucide-music', pdf: 'i-lucide-file-text', file: 'i-lucide-paperclip' }

const urls = new Map<File, string>()
function url(f: File) {
  let u = urls.get(f)
  if (!u) { u = URL.createObjectURL(f); urls.set(f, u) }
  return u
}
watch(() => props.files, (now) => {
  for (const [f, u] of urls) if (!now.includes(f)) { URL.revokeObjectURL(u); urls.delete(f) }
}, { deep: false })
onBeforeUnmount(() => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear() })

const viewable = computed(() => props.files.filter(f => kindOf(f) !== 'file'))
const shown = ref<number | null>(null)
const current = computed(() => shown.value === null ? null : viewable.value[shown.value] ?? null)
function open(f: File) { shown.value = viewable.value.indexOf(f) }
function step(d: number) {
  const n = viewable.value.length
  if (shown.value === null || n < 2) return
  shown.value = (shown.value + d + n) % n
}
// Arrow keys move while the viewer is open (not while a player has focus: they seek there).
function onKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement)?.closest?.('video, audio')) return
  if (e.key === 'ArrowLeft') step(-1)
  else if (e.key === 'ArrowRight') step(1)
}
watch(() => shown.value !== null, (on) => {
  if (on) window.addEventListener('keydown', onKey)
  else window.removeEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
function size(n: number) { return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB` }
function removeShown() {
  const f = current.value
  if (!f) return
  const i = props.files.indexOf(f)
  if (viewable.value.length <= 1) shown.value = null
  else if (shown.value! >= viewable.value.length - 1) shown.value = viewable.value.length - 2
  emit('remove', i)
}
</script>

<template>
  <div class="flex flex-wrap items-end gap-1.5">
    <div v-for="(f, i) in files" :key="`${i}:${f.name}:${f.size}`" class="relative group">
      <button
        v-if="kindOf(f) === 'image' || kindOf(f) === 'video'" type="button"
        class="block size-14 overflow-hidden rounded-md border obs-border bg-elevated cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]"
        :aria-label="tr('View {name}', { name: f.name })" :title="tr('{name} · {size} · click to view', { name: f.name, size: size(f.size) })" @click="open(f)"
      >
        <img v-if="kindOf(f) === 'image'" :src="url(f)" :alt="f.name" class="size-full object-cover">
        <template v-else>
          <video :src="url(f)" preload="metadata" muted class="size-full object-cover pointer-events-none" />
          <UIcon name="i-lucide-play" class="absolute inset-0 m-auto size-5 text-white drop-shadow" />
        </template>
      </button>
      <button
        v-else type="button" class="inline-flex items-center gap-1 max-w-60 h-7 rounded-md border obs-border pl-2 pr-6 text-[11px] text-muted"
        :class="kindOf(f) !== 'file' ? 'hover:bg-elevated cursor-pointer' : 'cursor-default'" :title="`${f.name} · ${size(f.size)}`"
        @click="kindOf(f) !== 'file' && open(f)"
      >
        <UIcon :name="ICON[kindOf(f)]" class="size-3 shrink-0" /><span class="truncate">{{ f.name }}</span>
      </button>
      <button
        type="button" class="absolute -top-1.5 -right-1.5 grid place-items-center size-4 rounded-full bg-[var(--ui-bg)] border obs-border text-muted hover:text-highlighted"
        :class="kindOf(f) === 'image' || kindOf(f) === 'video' ? '' : '!top-1.5 !right-1 border-0 bg-transparent'"
        :aria-label="tr('Remove {name}', { name: f.name })" :title="tr('Remove')" @click="emit('remove', i)"
      >
        <UIcon name="i-lucide-x" class="size-3" />
      </button>
    </div>

    <UModal
      :open="!!current" :title="current?.name ?? tr('Attachment')"
      :description="current ? (viewable.length > 1 ? tr('{size} · {n} of {total} · arrow keys to move · not sent yet', { size: size(current.size), n: (shown ?? 0) + 1, total: viewable.length }) : tr('{size} · not sent yet', { size: size(current.size) })) : undefined"
      :ui="{ content: 'w-full sm:max-w-[min(1200px,95vw)]' }" @update:open="(v: boolean) => { if (!v) shown = null }"
    >
      <template #body>
        <div v-if="current" class="relative flex items-center justify-center min-h-40">
          <img v-if="kindOf(current) === 'image'" :src="url(current)" :alt="current.name" class="max-h-[72vh] max-w-full object-contain rounded-md">
          <video v-else-if="kindOf(current) === 'video'" :key="url(current)" :src="url(current)" controls autoplay class="max-h-[72vh] max-w-full rounded-md bg-black" />
          <audio v-else-if="kindOf(current) === 'audio'" :key="url(current)" :src="url(current)" controls autoplay class="w-full" />
          <iframe v-else :src="url(current)" :title="current.name" class="w-full h-[72vh] rounded-md border obs-border bg-white" />
          <template v-if="viewable.length > 1">
            <UButton icon="i-lucide-chevron-left" color="neutral" variant="solid" class="absolute left-1" :aria-label="tr('Previous')" @click="step(-1)" />
            <UButton icon="i-lucide-chevron-right" color="neutral" variant="solid" class="absolute right-1" :aria-label="tr('Next')" @click="step(1)" />
          </template>
        </div>
        <div v-if="current" class="mt-2 flex justify-end">
          <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-trash-2" :label="tr('Remove')" @click="removeShown" />
        </div>
      </template>
    </UModal>
  </div>
</template>
