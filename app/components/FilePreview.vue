<script setup lang="ts">
// A file shown rendered: HTML mockups (clickable, links between pages work), SVG, images, video, PDF, 3D models (.glb). The page runs
// sandboxed in its own opaque origin (server/utils/preview.ts), so its scripts can't reach the dashboard.
import type { PreviewKind } from '#shared/types'

const props = defineProps<{ url: string, kind: PreviewKind, name: string, rev?: number, thumb?: boolean }>()
// A new rev (file changed on disk, Reload) loads it again; the query is ignored by the server.
const src = computed(() => props.rev ? `${props.url}${props.url.includes('?') ? '&' : '?'}r=${props.rev}` : props.url)
const SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals allow-downloads'
</script>

<template>
  <!-- Thumbnail: a desktop-sized page drawn at a quarter size, not interactive. -->
  <div v-if="thumb && kind === 'html'" class="relative w-full h-full overflow-hidden bg-white">
    <iframe :src="src" :sandbox="SANDBOX" loading="lazy" tabindex="-1" aria-hidden="true" class="absolute left-0 top-0 w-[400%] h-[400%] origin-top-left scale-25 pointer-events-none border-0" />
  </div>
  <iframe v-else-if="kind === 'html'" :src="src" :sandbox="SANDBOX" :title="tr('Preview of {name}', { name })" class="w-full h-full border-0 bg-white" />
  <!-- Chrome shows no PDF in a sandboxed frame; its viewer is apart from the page. -->
  <iframe v-else-if="kind === 'pdf' && !thumb" :src="src" :title="tr('Preview of {name}', { name })" class="w-full h-full border-0" />
  <div v-else-if="kind === 'svg' || kind === 'image'" class="w-full h-full grid place-items-center overflow-auto obs-checker" :class="thumb ? '' : 'p-4'">
    <img :src="src" :alt="name" :loading="thumb ? 'lazy' : undefined" class="max-w-full max-h-full object-contain">
  </div>
  <div v-else-if="kind === 'video' && !thumb" class="w-full h-full grid place-items-center bg-black">
    <video :src="src" controls class="max-w-full max-h-full" />
  </div>
  <LazyModelView v-else-if="kind === 'model' && !thumb" :src="src" :name="name" />
  <div v-else class="w-full h-full grid place-items-center text-dimmed">
    <UIcon :name="kind === 'video' ? 'i-lucide-film' : kind === 'pdf' ? 'i-lucide-file-text' : kind === 'model' ? 'i-lucide-box' : 'i-lucide-file'" class="size-8" />
  </div>
</template>

<style scoped>
.obs-checker {
  background-color: var(--ui-bg);
  background-image: linear-gradient(45deg, var(--ui-border-muted) 25%, transparent 25%), linear-gradient(-45deg, var(--ui-border-muted) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--ui-border-muted) 75%), linear-gradient(-45deg, transparent 75%, var(--ui-border-muted) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}
</style>
