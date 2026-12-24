import type { ActivityEvent, LiveSnapshot, ServerState, SessionView } from '#shared/types'

export interface LiveState {
  sessions: Record<string, SessionView>
  events: ActivityEvent[]
  today: LiveSnapshot['today']
  openApprovals: number
  serverAlerts: boolean
  connected: boolean
  loaded: boolean
  lastEventAt: number | null
  lastUpdateAt: number | null
  serverOffset: number
}

export function useLive() {
  return useState<LiveState>('live', () => ({
    sessions: {},
    events: [],
    today: { turns: 0, tokens: 0, sessions: 0, failures: 0 },
    openApprovals: 0,
    serverAlerts: false,
    connected: false,
    loaded: false,
    lastEventAt: null,
    lastUpdateAt: null,
    serverOffset: 0
  }))
}

/** A clock that ticks once a second, shared by every elapsed-time label. */
export function useNow() {
  return useState<number>('now', () => Date.now())
}

/** Opens the agent inspector for a session, keeping the current page and filters. */
export function useInspector() {
  const route = useRoute()
  const router = useRouter()
  /** `agent` scrolls the inspector to that subagent and expands its final report. */
  const open = (sessionId: string, tab?: string, agent?: string) => {
    const { agent: _old, ...rest } = route.query
    router.replace({ query: { ...rest, session: sessionId, ...(tab ? { tab } : {}), ...(agent ? { agent } : {}) } })
  }
  const close = () => {
    const { session, tab, agent, ...rest } = route.query
    router.replace({ query: rest })
  }
  const current = computed(() => (typeof route.query.session === 'string' ? route.query.session : null))
  return { open, close, current }
}

export async function copyText(text: string, label = tr('Copied')) {
  try {
    await navigator.clipboard.writeText(text)
    useToast().add({ title: label, description: text.length > 80 ? `${text.slice(0, 80)}…` : text, icon: 'i-lucide-clipboard-check', duration: 2000 })
  } catch {
    useToast().add({ title: tr('Copy failed'), color: 'error', duration: 2000 })
  }
}

/** True while a page shows the selected session in its own pane, so the layout's slide-over stays shut. */
/** The session last opened (Crew or List): its Crew card is marked, and the code panel's tree starts in its folder.
 *  Kept in this browser; set from layouts/default.vue whenever a session opens. */
export function useActiveSession() {
  return useState<string | null>('active-session', () => (import.meta.client ? localStorage.getItem('observer:active-session') : null))
}

export function useInspectorDocked() {
  return useState<boolean>('inspector-docked', () => false)
}

/** The server's own state (rebuild or update in progress, a newer Crewdeck online), kept fresh by UpdateButton.vue. */
export function useServerState() {
  return useState<ServerState | null>('server-state', () => null)
}

/** The "What's new" window (WhatsNew.vue). */
export function useWhatsNewOpen() {
  return useState<boolean>('whats-new-open', () => false)
}

/** Settings open as a modal from the navbar on every page. */
export function useSettingsOpen() {
  return useState<boolean>('settings-open', () => false)
}

/** Tracks a min-width media query (client only; false until mounted). */
export function useMinWidth(px: number) {
  const ok = ref(false)
  let mq: MediaQueryList | null = null
  const sync = () => { ok.value = !!mq?.matches }
  onMounted(() => { mq = window.matchMedia(`(min-width: ${px}px)`); sync(); mq.addEventListener('change', sync) })
  onBeforeUnmount(() => mq?.removeEventListener('change', sync))
  return ok
}
