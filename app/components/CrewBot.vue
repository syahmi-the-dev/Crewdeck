<script setup lang="ts">
// One Crew robot: a 2D canvas that the shared three.js stage (app/lib/robot.ts) copies its picture to.
// No WebGL in this browser: a still robot icon instead.
import type { Robot } from '~/lib/robot'

const props = defineProps<{ kind: 'captain' | 'bolt', state: string, color?: string }>()
const GREY = ['ended', 'stopped']

const el = useTemplateRef<HTMLCanvasElement>('el')
const unavailable = ref(false)
let robot: Robot | null = null
let io: IntersectionObserver | null = null
let ro: ResizeObserver | null = null

onMounted(async () => {
  const { addRobot } = await import('~/lib/robot')
  if (!el.value) return
  try { robot = addRobot(el.value, props.kind, props.state, props.color) } catch { unavailable.value = true; return }
  // Off-screen robots stop drawing.
  io = new IntersectionObserver(([e]) => robot?.setVisible(e!.isIntersecting))
  io.observe(el.value)
  ro = new ResizeObserver(() => robot?.resize())
  ro.observe(el.value)
})
watch(() => props.state, s => robot?.setState(s))
watch(() => props.color, c => robot?.setColor(c))
onBeforeUnmount(() => { io?.disconnect(); ro?.disconnect(); robot?.remove(); robot = null })
</script>

<template>
  <span v-if="unavailable" aria-hidden="true" class="grid place-items-center size-full" :class="GREY.includes(state) ? 'grayscale opacity-55' : ''"><UIcon name="i-lucide-bot" class="size-1/2 text-stone-800" /></span>
  <canvas v-else ref="el" aria-hidden="true" class="block size-full transition-[filter,opacity] duration-700" :class="GREY.includes(state) ? 'grayscale opacity-55' : ''" />
</template>
