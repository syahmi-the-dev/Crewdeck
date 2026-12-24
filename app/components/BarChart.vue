<script setup lang="ts">
// Single-series bar chart. Vertical for time (x = days), horizontal for ranked categories.
// Thin bars, 2px rounded data end anchored to the baseline, hover tooltip, recessive grid.
export interface BarDatum { key: string, label: string, value: number, detail?: string[] }

const props = withDefaults(defineProps<{
  data: BarDatum[]
  orientation?: 'vertical' | 'horizontal'
  format?: (v: number) => string
  height?: number
  ariaLabel: string
  integer?: boolean
}>(), { orientation: 'vertical', height: 220, format: (v: number) => String(v) })

const hover = ref<number | null>(null)
const tipPos = ref({ x: 0, y: 0 })
const wrap = useTemplateRef<HTMLDivElement>('wrap')
const width = ref(600)
let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = Math.max(240, Math.floor(e!.contentRect.width)) })
  if (wrap.value) ro.observe(wrap.value)
})
onBeforeUnmount(() => ro?.disconnect())

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}
const max = computed(() => {
  const v = Math.max(0, ...props.data.map(d => d.value))
  if (props.integer) return Math.max(1, Math.ceil(niceMax(v) / 4)) * 4
  return niceMax(v)
})
const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map(f => f * max.value))

// vertical layout
const V = computed(() => {
  const left = 52, right = 8, top = 10, bottom = 26
  const w = width.value - left - right
  const h = props.height - top - bottom
  const n = Math.max(1, props.data.length)
  const slot = w / n
  const bw = Math.max(4, Math.min(28, slot * 0.62))
  return { left, top, w, h, slot, bw, bottom }
})
const labelEvery = computed(() => Math.max(1, Math.ceil(props.data.length / Math.floor(V.value.w / 44))))

// horizontal layout
const H = computed(() => {
  const labelW = Math.min(180, Math.max(90, width.value * 0.28)), right = 64, row = 30
  return { labelW, right, row, w: width.value - labelW - right - 8, h: props.data.length * row }
})

function barPath(x: number, y: number, w: number, h: number, horizontal: boolean) {
  const r = Math.min(2, horizontal ? h / 2 : w / 2, horizontal ? w : h)
  if (w <= 0 || h <= 0) return ''
  if (horizontal) return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
}

function onMove(i: number, ev: MouseEvent) {
  hover.value = i
  const rect = wrap.value!.getBoundingClientRect()
  tipPos.value = { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
}
</script>

<template>
  <div ref="wrap" class="relative w-full" @mouseleave="hover = null">
    <svg v-if="orientation === 'vertical'" :width="width" :height="height" role="img" :aria-label="ariaLabel" class="block">
      <g>
        <template v-for="t in ticks" :key="t">
          <line :x1="V.left" :x2="V.left + V.w" :y1="V.top + V.h - (t / max) * V.h" :y2="V.top + V.h - (t / max) * V.h" stroke="var(--viz-grid)" />
          <text :x="V.left - 8" :y="V.top + V.h - (t / max) * V.h + 4" text-anchor="end" font-size="11" fill="var(--viz-axis)" class="tnum">{{ format(t) }}</text>
        </template>
      </g>
      <g v-for="(d, i) in data" :key="d.key">
        <rect :x="V.left + i * V.slot" :y="V.top" :width="V.slot" :height="V.h" fill="transparent" @mousemove="onMove(i, $event)" />
        <rect v-if="hover === i" :x="V.left + i * V.slot + 1" :y="V.top" :width="V.slot - 2" :height="V.h" fill="var(--ui-text)" opacity="0.04" pointer-events="none" />
        <path :d="barPath(V.left + i * V.slot + (V.slot - V.bw) / 2, V.top + V.h - (d.value / max) * V.h, V.bw, (d.value / max) * V.h, false)" fill="var(--viz-series-1)" :opacity="hover === null || hover === i ? 1 : 0.55" pointer-events="none" />
        <text v-if="i % labelEvery === 0" :x="V.left + i * V.slot + V.slot / 2" :y="V.top + V.h + 17" text-anchor="middle" font-size="11" fill="var(--viz-axis)">{{ d.label }}</text>
      </g>
      <line :x1="V.left" :x2="V.left + V.w" :y1="V.top + V.h" :y2="V.top + V.h" stroke="var(--viz-axis)" stroke-opacity="0.5" />
    </svg>

    <svg v-else :width="width" :height="Math.max(H.h, 30)" role="img" :aria-label="ariaLabel" class="block">
      <g v-for="(d, i) in data" :key="d.key" @mousemove="onMove(i, $event)">
        <rect x="0" :y="i * H.row" :width="width" :height="H.row" fill="transparent" />
        <text :x="H.labelW - 10" :y="i * H.row + H.row / 2 + 4" text-anchor="end" font-size="12" fill="var(--ui-text)">{{ d.label.length > 24 ? `${d.label.slice(0, 23)}…` : d.label }}</text>
        <rect :x="H.labelW" :y="i * H.row + 6" :width="H.w" :height="H.row - 12" fill="var(--viz-grid)" opacity="0.5" rx="2" />
        <path :d="barPath(H.labelW, i * H.row + 7, (d.value / max) * H.w, H.row - 14, true)" fill="var(--viz-series-1)" :opacity="hover === null || hover === i ? 1 : 0.55" />
        <text :x="H.labelW + (d.value / max) * H.w + 8" :y="i * H.row + H.row / 2 + 4" font-size="11.5" fill="var(--ui-text-muted)" class="tnum">{{ format(d.value) }}</text>
      </g>
    </svg>

    <div
      v-if="hover !== null && data[hover]"
      class="pointer-events-none absolute z-10 rounded-lg border obs-border bg-[var(--obs-surface)] shadow-lg px-3 py-2 text-xs min-w-36"
      :style="{ left: `${Math.min(tipPos.x + 14, width - 190)}px`, top: `${Math.max(0, tipPos.y - 10)}px` }"
    >
      <div class="font-semibold text-highlighted">{{ data[hover].label }}</div>
      <div class="mt-0.5 flex items-center gap-1.5 text-highlighted tnum"><span class="size-2 rounded-sm bg-[var(--viz-series-1)]" />{{ format(data[hover].value) }}</div>
      <div v-for="line in data[hover].detail ?? []" :key="line" class="text-muted tnum">{{ line }}</div>
    </div>
  </div>
</template>
