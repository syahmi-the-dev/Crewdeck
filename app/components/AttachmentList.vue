<script setup lang="ts">
import type { Attachment } from '#shared/types'

// Files on one message: images as thumbnails (`small`: tiny ones; click: a viewer with previous / next), video and audio with the
// browser's own controls, PDFs in the browser's reader, anything else as a download. Missing files say so.
const props = defineProps<{ files: Attachment[], small?: boolean }>()

const url = (f: Attachment) => f.url ?? `/api/files/${f.ref.split('/').map(encodeURIComponent).join('/')}`
const ICON: Record<Attachment['kind'], string> = { image: 'i-lucide-image', video: 'i-lucide-video', audio: 'i-lucide-music', pdf: 'i-lucide-file-text', file: 'i-lucide-file' }
const images = computed(() => props.files.filter(f => f.kind === 'image'))
const others = computed(() => props.files.filter(f => f.kind !== 'image'))

const missing = ref(new Set<string>())
const gone = (f: Attachment) => { missing.value = new Set(missing.value).add(f.ref) }

const shown = ref<number | null>(null)
const current = computed(() => shown.value === null ? null : images.value[shown.value] ?? null)
function step(d: number) {
  if (shown.value === null || images.value.length < 2) return
  shown.value = (shown.value + d + images.value.length) % images.value.length
}
defineShortcuts({ arrowleft: () => step(-1), arrowright: () => step(1) })

const pdf = ref<Attachment | null>(null)
</script>

<template>
  <div class="flex flex-col items-end gap-1.5 min-w-0">
    <div v-if="images.length" class="flex flex-wrap justify-end gap-1.5">
      <template v-for="(f, i) in images" :key="f.ref">
        <span v-if="missing.has(f.ref)" class="obs-file text-dimmed"><UIcon :name="ICON.image" class="size-3.5 shrink-0" /><span class="truncate">{{ tr('{name} · no longer available', { name: f.name }) }}</span></span>
        <button v-else type="button" class="rounded-md cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]" :aria-label="tr('Open image {name}', { name: f.name })" @click="shown = i">
          <img :src="url(f)" :alt="f.name" loading="lazy" :class="small ? 'h-6 max-w-11' : 'h-28 max-w-56'" class="object-cover rounded-md border obs-border bg-elevated" @error="gone(f)">
        </button>
      </template>
    </div>
    <template v-for="f in others" :key="f.ref">
      <span v-if="missing.has(f.ref)" class="obs-file text-dimmed"><UIcon :name="ICON[f.kind]" class="size-3.5 shrink-0" /><span class="truncate">{{ tr('{name} · no longer available', { name: f.name }) }}</span></span>
      <video v-else-if="f.kind === 'video'" :src="url(f)" controls preload="metadata" class="max-h-72 max-w-full rounded-md border obs-border bg-black" :aria-label="f.name" @error="gone(f)" />
      <audio v-else-if="f.kind === 'audio'" :src="url(f)" controls preload="metadata" class="max-w-full" :aria-label="f.name" @error="gone(f)" />
      <button v-else-if="f.kind === 'pdf'" type="button" class="obs-file hover:bg-elevated cursor-pointer" @click="pdf = f">
        <UIcon :name="ICON.pdf" class="size-3.5 shrink-0" /><span class="truncate">{{ f.name }}</span><span class="text-dimmed shrink-0">· {{ tr('Open') }}</span>
      </button>
      <a v-else :href="url(f)" download class="obs-file hover:bg-elevated">
        <UIcon :name="ICON.file" class="size-3.5 shrink-0" /><span class="truncate">{{ f.name }}</span><UIcon name="i-lucide-download" class="size-3.5 shrink-0 text-dimmed" />
      </a>
    </template>

    <UModal
      :open="!!current" :title="current?.name ?? tr('Image')" :description="images.length > 1 ? tr('{n} of {total} · arrow keys to move', { n: (shown ?? 0) + 1, total: images.length }) : undefined"
      :ui="{ content: 'w-full sm:max-w-[min(1200px,95vw)]' }" @update:open="(v: boolean) => { if (!v) shown = null }"
    >
      <template #body>
        <div v-if="current" class="relative flex items-center justify-center min-h-40">
          <img :src="url(current)" :alt="current.name" class="max-h-[72vh] max-w-full object-contain rounded-md">
          <template v-if="images.length > 1">
            <UButton icon="i-lucide-chevron-left" color="neutral" variant="solid" class="absolute left-1" :aria-label="tr('Previous image')" @click="step(-1)" />
            <UButton icon="i-lucide-chevron-right" color="neutral" variant="solid" class="absolute right-1" :aria-label="tr('Next image')" @click="step(1)" />
          </template>
        </div>
        <div v-if="current" class="mt-2 text-right text-xs"><a :href="url(current)" target="_blank" class="underline text-muted hover:text-highlighted">{{ tr('Open original') }}</a></div>
      </template>
    </UModal>

    <UModal :open="!!pdf" :title="pdf?.name ?? 'PDF'" :ui="{ content: 'w-full sm:max-w-[min(1100px,95vw)]' }" @update:open="(v: boolean) => { if (!v) pdf = null }">
      <template #body>
        <iframe v-if="pdf" :src="url(pdf)" :title="pdf.name" class="w-full h-[75vh] rounded-md border obs-border bg-white" />
        <div v-if="pdf" class="mt-2 text-right text-xs"><a :href="url(pdf)" target="_blank" class="underline text-muted hover:text-highlighted">{{ tr('Open in a new tab') }}</a></div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.obs-file { display: inline-flex; align-items: center; gap: .375rem; max-width: 100%; padding: .375rem .625rem; border: 1px solid var(--ui-border); border-radius: var(--ui-radius); font-size: 12px; color: var(--ui-text-muted); }
</style>
