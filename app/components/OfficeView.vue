<script setup lang="ts">
import type { AgentView, SessionView } from '#shared/types'
import type { Room } from '~/lib/office'
import { DESKS, PER_FLOOR } from '~/lib/officeLayout'

// Office view (ADR 0044): each session at a desk in a 3D room (app/lib/office.ts), five desks to a floor. The characters
// are the Crew characters (CrewBot.vue, the user's Crew theme), drawn on top of the room at their desks; working subagents
// stand in front of the desk. A session keeps its desk while it is on the board (`onBoard`: hidden by a filter too); a
// newcomer takes the first free one. Desks and floor are kept in useState, so they outlast the view being unmounted (Crew
// and back, or a search that matched nothing for a moment).
const props = defineProps<{ sessions: SessionView[], onBoard?: string[], highlightId?: string | null }>()
const now = useNow()
const { open } = useInspector()
const active = useActiveSession()
const colorMode = useColorMode()
const { colors } = useColors()
const HELPERS = 3

// ---------- desks ----------
const deskOf = useState<Record<string, number>>('office-desks', () => ({}))
watch(() => [props.sessions.map(s => s.id), props.onBoard ?? []] as const, ([ids, board]) => {
  const keep = new Set([...ids, ...board])
  const next: Record<string, number> = {}
  for (const [id, d] of Object.entries(deskOf.value)) if (keep.has(id)) next[id] = d
  const taken = new Set(Object.values(next))
  let free = 0
  for (const id of ids) {
    if (next[id] !== undefined) continue
    while (taken.has(free)) free++
    next[id] = free
    taken.add(free)
  }
  deskOf.value = next
}, { immediate: true })

/** Floors that have a shown session, in order. A filter or sessions leaving can empty a floor: it is skipped. */
// A session without a desk yet (the desk watcher has not run) is left out rather than read as floor NaN.
const deskFor = (id: string) => deskOf.value[id]
const used = computed(() => [...new Set(props.sessions.map(s => deskFor(s.id)).filter((d): d is number => d !== undefined).map(d => Math.floor(d / PER_FLOOR)))].sort((a, b) => a - b))
const floors = computed(() => (used.value.at(-1) ?? 0) + 1)
const floor = useState('office-floor', () => 0)
const prevFloor = computed(() => used.value.filter(f => f < floor.value).at(-1))
const nextFloor = computed(() => used.value.find(f => f > floor.value))
// The floor in view lost its last shown session: go to the nearest one that has one.
watch(used, (u) => {
  if (!u.length || u.includes(floor.value)) return
  floor.value = u.reduce((best, f) => (Math.abs(f - floor.value) < Math.abs(best - floor.value) ? f : best), u[0]!)
}, { immediate: true })
/** The five desks of this floor: the session at each, or null. */
const desks = computed(() => {
  const at: (SessionView | null)[] = Array.from({ length: PER_FLOOR }, () => null)
  for (const s of props.sessions) {
    const d = deskFor(s.id)
    if (d !== undefined && Math.floor(d / PER_FLOOR) === floor.value) at[d % PER_FLOOR] = s
  }
  return at
})
// The keyboard highlight (useTriage) on another floor: go there.
watch(() => props.highlightId, (h) => {
  const d = h ? deskOf.value[h] : undefined
  if (d !== undefined) floor.value = Math.floor(d / PER_FLOOR)
})

// ---------- subagents (as in Crew) ----------
function activity(tool: string | null): string {
  if (!tool) return 'thinking'
  const t = tool.toLowerCase()
  if (/todo|task|plan/.test(t)) return 'planning'
  if (/bash|powershell|command|terminal|shell|exec/.test(t)) return 'typing'
  if (/edit|write|replace|notebook|create|patch|delete|move/.test(t)) return 'hammering'
  if (/read|grep|glob|search|find|list|view|fetch|web|browse|get/.test(t)) return 'searching'
  return 'planning'
}
const boltState = (a: AgentView) => (a.status === 'working' ? activity(a.currentTool) : a.status)
function headColor(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('explore')) return '#7dd3fc'
  if (t.includes('plan')) return '#c4b5fd'
  if (t.includes('general')) return '#fde047'
  return '#fdba74'
}
const busy = (s: SessionView) => s.agents.filter(a => !a.isMain && (a.status === 'working' || a.status === 'needs_approval'))
const helpers = (s: SessionView) => busy(s).slice(0, HELPERS)
/** Busy subagents beyond the three shown, for a "+n" beside them. */
const more = (s: SessionView) => Math.max(0, busy(s).length - HELPERS)
const statusKey = (s: SessionView) => sessionMeta(s).dot.split(' ')[0]!.slice(3)

// ---------- the room ----------
const stage = useTemplateRef<HTMLDivElement>('stage')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const unavailable = ref(false)
const size = ref({ w: 0, h: 0, k: 1 })
let room: Room | null = null
let ro: ResizeObserver | null = null
let made: typeof import('~/lib/office') | null = null

function draw() {
  if (!room || !stage.value) return
  room.draw(desks.value.map(s => (s ? made!.statusColor(stage.value!, statusKey(s)) : null)))
}
function build() {
  room?.dispose()
  room = null
  if (!made || !canvas.value || !stage.value) return
  try { room = made.createRoom(canvas.value, colorMode.value === 'dark') } catch { unavailable.value = true; return }
  room.resize(stage.value.clientWidth, stage.value.clientHeight)
  size.value = { w: stage.value.clientWidth, h: stage.value.clientHeight, k: room.scale() }
  draw()
}
onMounted(async () => {
  made = await import('~/lib/office')
  build()
  ro = new ResizeObserver(() => {
    if (!room || !stage.value) return
    room.resize(stage.value.clientWidth, stage.value.clientHeight)
    size.value = { w: stage.value.clientWidth, h: stage.value.clientHeight, k: room.scale() }
    draw()
  })
  if (stage.value) ro.observe(stage.value)
})
watch(() => colorMode.value, () => nextTick(build))
watch(() => desks.value.map(s => (s ? statusKey(s) : '')).join(), () => draw())
// The user's own status colours (Settings → Colours) change the desk lights too; the new style is in place after the tick.
watch(colors, () => nextTick(draw), { deep: true })
onBeforeUnmount(() => { ro?.disconnect(); room?.dispose(true); room = null })

/** Where a desk's characters stand, in pixels of the stage. `size` is read so a resize moves them. */
const spots = computed(() => {
  const { k } = size.value
  if (!room || !k) return []
  return DESKS.map(([x, z], i) => {
    // The captain behind the desk, a little right of the screen; below the desk's back edge it is hidden by the desk.
    const feet = room!.toScreen(x + 0.05, 0, z - 0.4)
    const big = 2.7 * k
    const left = feet.x - big / 2
    const top = feet.y - big * 0.97
    const a = room!.toScreen(x - 1.6, 0.97, z + 0.075)
    const b = room!.toScreen(x + 1.6, 0.97, z + 0.075)
    const yAt = (px: number) => a.y + (px - a.x) * (b.y - a.y) / (b.x - a.x) - top
    const clip = `polygon(0 0, 100% 0, 100% ${yAt(left + big).toFixed(1)}px, 0 ${yAt(left).toFixed(1)}px)`
    const small = 1.3 * k
    const bolts = [0, 1, 2].map((j) => { const p = room!.toScreen(x + 0.2 + j, 0, z + 1.6); return { left: p.x - small / 2, top: p.y - small * 0.95, size: small } })
    const pin = room!.toScreen(x - 1.35, 0.85, z + 1.09)
    const extra = room!.toScreen(x + 0.2 + HELPERS, 0.3, z + 1.6)
    // Nearer to the camera = drawn over what is further away.
    const depth = (dx: number, dz: number) => Math.round((x + dx + z + dz + 20) * 10)
    return { i, captain: { left, top, size: big, clip, zIndex: depth(0.05, -0.4) }, bolts: bolts.map((b, j) => ({ ...b, zIndex: depth(0.2 + j, 1.6) })), pin, extra }
  })
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center gap-2 text-sm">
      <span class="obs-label">{{ tr('Office') }}</span>
      <span class="text-muted tnum">{{ trn(sessions.length, '{n} session', '{n} sessions') }}</span>
      <span class="flex-1" />
      <template v-if="floors > 1">
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-chevron-left" :disabled="prevFloor === undefined" :aria-label="tr('Previous floor')" @click="floor = prevFloor ?? floor" />
        <span class="tnum text-toned">{{ tr('Floor {n} of {total}', { n: floor + 1, total: floors }) }}</span>
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-chevron-right" :disabled="nextFloor === undefined" :aria-label="tr('Next floor')" @click="floor = nextFloor ?? floor" />
      </template>
    </div>

    <p v-if="unavailable" class="obs-card p-6 text-center text-sm text-muted">{{ tr('The office needs WebGL, which this browser does not offer. Crew and List show the same sessions.') }}</p>
    <div v-else ref="stage" class="obs-card relative isolate overflow-hidden aspect-[3/2] max-h-[70vh] w-full">
      <canvas ref="canvas" class="absolute inset-0 size-full" aria-hidden="true" />
      <template v-for="p in spots" :key="p.i">
        <template v-if="desks[p.i]">
          <button
            type="button"
            class="absolute cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)] rounded-md"
            :style="{ left: `${p.captain.left}px`, top: `${p.captain.top}px`, width: `${p.captain.size}px`, height: `${p.captain.size}px`, clipPath: p.captain.clip, zIndex: p.captain.zIndex }"
            :aria-label="`${tr('{name} session, {status}.', { name: desks[p.i]!.projectName, status: sessionMeta(desks[p.i]!).label })} ${tr('Open details.')}`"
            @click="open(desks[p.i]!.id)"
          >
            <CrewBot kind="captain" :state="desks[p.i]!.status" :who="desks[p.i]!.id" />
          </button>
          <button
            v-for="(a, j) in helpers(desks[p.i]!)" :key="a.id" type="button"
            class="absolute cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)] rounded-md"
            :style="{ left: `${p.bolts[j]!.left}px`, top: `${p.bolts[j]!.top}px`, width: `${p.bolts[j]!.size}px`, height: `${p.bolts[j]!.size}px`, zIndex: p.bolts[j]!.zIndex }"
            :aria-label="`${titleCase(a.type)}: ${agentMeta(a).label}. ${tr('Open details.')}`"
            @click="open(desks[p.i]!.id, 'overview', a.id)"
          >
            <CrewBot kind="bolt" :state="boltState(a)" :who="a.id" :color="headColor(a.type)" />
          </button>
          <button
            v-if="more(desks[p.i]!)" type="button"
            class="absolute z-[500] -translate-x-1/2 -translate-y-1/2 rounded-md border border-default bg-[var(--obs-surface)] px-1.5 py-0.5 text-[11px] font-bold tnum text-highlighted cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]"
            :style="{ left: `${p.extra.x}px`, top: `${p.extra.y}px` }"
            :aria-label="`${trn(more(desks[p.i]!), '{n} more subagent working', '{n} more subagents working')}. ${tr('Open details.')}`"
            @click="open(desks[p.i]!.id, 'overview')"
          >
            +{{ more(desks[p.i]!) }}
          </button>
          <span class="absolute z-[500] -translate-x-1/2 -translate-y-1/2 grid place-items-center size-5 rounded-full border border-default bg-[var(--obs-surface)] text-[11px] font-bold tnum text-highlighted pointer-events-none" :style="{ left: `${p.pin.x}px`, top: `${p.pin.y}px` }" aria-hidden="true">{{ p.i + 1 }}</span>
        </template>
      </template>
    </div>

    <ul class="grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))]" :aria-label="tr('Desks on this floor')">
      <template v-for="(s, i) in desks" :key="i">
        <li v-if="s" :data-session-id="s.id">
          <div
            class="h-full flex flex-col gap-1.5 rounded-md border-2 bg-[var(--obs-surface)] p-2.5 transition-colors duration-500"
            :class="[sessionMeta(s).ring, s.id === active ? 'outline-2 outline-offset-2 outline-[var(--obs-accent)]' : '', s.id === highlightId ? 'border-dashed' : '']"
          >
            <button type="button" class="flex flex-col gap-1 text-left min-w-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]" @click="open(s.id)">
              <span class="flex items-center gap-1.5 min-w-0">
                <span class="grid place-items-center size-5 shrink-0 rounded-full text-[11px] font-bold tnum" :class="sessionMeta(s).pill">{{ i + 1 }}</span>
                <span class="min-w-0 truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium" v-bind="projectBadge(s.projectColor)" :title="s.projectPath">{{ titleCase(s.projectName) }}</span>
                <span class="ml-auto shrink-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium" :class="sessionMeta(s).pill">
                  <UIcon :name="sessionMeta(s).icon" class="size-3" />{{ sessionMeta(s).label }}<template v-if="waitingFor(s, now)"> · {{ waitingFor(s, now)!.text }}</template>
                </span>
              </span>
              <span class="truncate text-[13px] font-semibold text-highlighted">{{ s.title || s.currentTask || tr('No task yet') }}</span>
              <span class="truncate text-xs" :class="s.status === 'failed' ? sessionMeta(s).text : 'text-toned'">{{ sessionPhase(s, now) }}</span>
            </button>
            <ApprovalButtons v-if="s.status === 'needs_approval' && s.openApproval?.until" :approval="s.openApproval" :session-id="s.id" />
          </div>
        </li>
      </template>
    </ul>
  </div>
</template>
