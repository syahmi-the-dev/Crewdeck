<script setup lang="ts">
// Settings → Colours: background, accent, main buttons, and two colours per robot status (useColors). Applied at once.
const colorMode = useColorMode()
const { colors, set } = useColors()
const dark = computed(() => colorMode.value === 'dark')
const bgKey = computed(() => (dark.value ? 'bgDark' as const : 'bgLight' as const))

const BASE = computed(() => [
  { key: bgKey.value, label: tr('Background'), hint: dark.value ? tr('Of the dark theme; the other theme has its own. Kept dark enough to read on.') : tr('Of the light theme; the other theme has its own. Kept light enough to read on.'), probe: 'bg-default' },
  { key: 'accent' as const, label: tr('Accent'), hint: tr('Selected things, the logo, links and meters.'), probe: 'bg-[var(--obs-accent)]' },
  { key: 'button' as const, label: tr('Main buttons'), hint: tr('New chat, Save, Approve. Follows the accent until you choose one.'), probe: 'bg-[var(--obs-btn)]' }
])

// A colour field shows #rrggbb only: read what is on the screen now, whatever way it was written.
const root = useTemplateRef<HTMLElement>('root')
const shown = ref<Record<string, string>>({})
const px = import.meta.client ? Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }) : null
function toHex(css: string) {
  if (!px) return '#000000'
  px.clearRect(0, 0, 1, 1)
  px.fillStyle = css
  px.fillRect(0, 0, 1, 1)
  return `#${[...px.getImageData(0, 0, 1, 1).data].slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('')}`
}
async function look() {
  await nextTick()
  const next: Record<string, string> = {}
  for (const el of root.value?.querySelectorAll<HTMLElement>('[data-probe]') ?? []) {
    const s = getComputedStyle(el)
    next[el.dataset.probe!] = toHex(el.dataset.probe!.endsWith('.ring') ? s.borderTopColor : s.backgroundColor)
  }
  shown.value = next
}
onMounted(look)
watch([colors, dark], look)

const setBase = (key: 'bgDark' | 'bgLight' | 'accent' | 'button', v?: string) => set({ ...colors.value, [key]: v })
function setStatus(key: ColorStatus, part: 'fill' | 'ring', v: string) {
  set({ ...colors.value, status: { ...colors.value.status, [key]: { ...colors.value.status[key], [part]: v } } })
}
const resetStatus = (key: ColorStatus) => set({ ...colors.value, status: { ...colors.value.status, [key]: undefined } })
const value = (e: Event) => (e.target as HTMLInputElement).value
</script>

<template>
  <div ref="root" class="space-y-6">
    <section class="space-y-3">
      <div v-for="b in BASE" :key="b.key" class="flex items-center gap-3">
        <div class="flex-1 min-w-0">
          <div class="text-highlighted">{{ b.label }}</div>
          <div class="text-xs text-muted">{{ b.hint }}</div>
        </div>
        <span class="hidden" :class="b.probe" :data-probe="b.key" aria-hidden="true" />
        <input type="color" class="obs-swatch" :value="colors[b.key] ?? shown[b.key] ?? '#000000'" :aria-label="tr('{name} colour', { name: b.label })" @input="setBase(b.key, value($event))">
        <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-ccw" :class="colors[b.key] ? '' : 'invisible'" :aria-label="tr('{name}: back to the default', { name: b.label })" :title="tr('Back to the default')" @click="setBase(b.key)" />
      </div>
    </section>

    <section>
      <div class="flex items-end gap-3 pb-2 border-b obs-border">
        <div class="flex-1 min-w-0">
          <h3 class="font-semibold text-highlighted">{{ tr('Robot status') }}</h3>
          <p class="text-xs text-muted">{{ tr('Cards, labels and subagents use the same colours. The border follows the fill until you choose one.') }}</p>
        </div>
        <span class="w-9 text-center text-[11px] text-muted">{{ tr('Fill') }}</span>
        <span class="w-9 text-center text-[11px] text-muted">{{ tr('Border') }}</span>
        <span class="w-6" />
      </div>
      <ul class="divide-y divide-[var(--ui-border-muted)]">
        <li v-for="k in COLOR_STATUSES" :key="k" class="flex items-center gap-3 py-2">
          <span class="size-12 shrink-0 rounded-full border-[3px] overflow-hidden" :class="[COLOR_LOOKS[k].ring, COLOR_LOOKS[k].fill]" :data-probe="`${k}.fill`">
            <CrewBot :kind="k === 'completed' ? 'bolt' : 'captain'" :state="k === 'rate_limited' ? 'failed' : k === 'pausing' ? 'thinking' : k" />
          </span>
          <span class="hidden" :class="COLOR_LOOKS[k].ring" :data-probe="`${k}.ring`" aria-hidden="true" />
          <span class="flex-1 min-w-0">
            <span class="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium" :class="COLOR_LOOKS[k].pill"><UIcon :name="COLOR_LOOKS[k].icon" class="size-3.5" />{{ k === 'ended' ? tr('{status} / Stopped', { status: COLOR_LOOKS[k].label }) : COLOR_LOOKS[k].label }}</span>
          </span>
          <input type="color" class="obs-swatch" :value="colors.status[k]?.fill ?? shown[`${k}.fill`] ?? '#000000'" :aria-label="tr('{name}: fill colour', { name: COLOR_LOOKS[k].label })" @input="setStatus(k, 'fill', value($event))">
          <input type="color" class="obs-swatch" :value="colors.status[k]?.ring ?? shown[`${k}.ring`] ?? '#000000'" :aria-label="tr('{name}: border colour', { name: COLOR_LOOKS[k].label })" @input="setStatus(k, 'ring', value($event))">
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-ccw" :class="colors.status[k] ? '' : 'invisible'" :aria-label="tr('{name}: back to the default', { name: COLOR_LOOKS[k].label })" :title="tr('Back to the default')" @click="resetStatus(k)" />
        </li>
      </ul>
    </section>

    <div class="flex items-center gap-3">
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-rotate-ccw" :disabled="!anyColor(colors)" @click="set({ status: {} })">{{ tr('All back to the defaults') }}</UButton>
      <span class="text-xs text-dimmed">{{ tr('Colours belong to this browser and apply at once. Text on a colour turns black or white by itself.') }}</span>
    </div>
  </div>
</template>

<style scoped>
.obs-swatch { width: 36px; height: 28px; flex: none; padding: 2px; border: 1px solid var(--ui-border-accented); border-radius: 4px; background: var(--obs-surface); cursor: pointer; }
.obs-swatch::-webkit-color-swatch-wrapper { padding: 0; }
.obs-swatch::-webkit-color-swatch { border: 0; border-radius: 2px; }
.obs-swatch:focus-visible { outline: 2px solid var(--obs-accent); outline-offset: 1px; }
</style>
