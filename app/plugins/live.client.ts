import type { ActivityEvent, LiveSnapshot, SessionView } from '#shared/types'

export default defineNuxtPlugin(() => {
  const live = useLive()
  const now = useNow()
  let es: EventSource | null = null
  let retry = 1000

  setInterval(() => (now.value = Date.now()), 1000)

  async function snapshot() {
    try {
      const data = await $fetch<LiveSnapshot>('/api/live', { query: { since: startOfToday() } })
      const map: Record<string, SessionView> = {}
      for (const s of data.sessions) map[s.id] = s
      live.value.sessions = map
      live.value.events = data.events
      live.value.today = data.today
      live.value.serverAlerts = data.serverAlerts
      live.value.openApprovals = data.openApprovals
      live.value.serverOffset = data.serverTime - Date.now()
      live.value.lastUpdateAt = Date.now()
      live.value.lastEventAt = Math.max(0, ...data.sessions.map(s => s.lastEventAt)) || live.value.lastEventAt
      live.value.loaded = true
    } catch {
      live.value.loaded = true
    }
  }

  const sounds = useCrewSounds()
  function notify(prev: SessionView | undefined, next: SessionView) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    if (localStorage.getItem('observer:notify') === 'off') return
    // One notification for one thing: none when Windows shows the server's, none while you look at Crewdeck.
    if (live.value.serverAlerts || document.hasFocus()) return
    // A new browser-answerable request counts even when the session was already waiting.
    const remote = next.openApproval?.until ? next.openApproval : null
    const newRemote = remote && remote.id !== prev?.openApproval?.id
    if (prev?.status === next.status && !newRemote) return
    if (next.status !== 'needs_approval' && next.status !== 'failed') return
    const question = remote?.toolName === 'AskUserQuestion'
    const title = next.status === 'needs_approval' ? `${question ? tr('Question') : tr('Needs approval')} · ${next.projectName}` : `${tr('Failed')} · ${next.projectName}`
    const left = remote ? Math.round((remote.until! - Date.now() - (live.value.serverOffset ?? 0)) / 1000) : 0
    const body = [trServer(next.statusDetail ?? '') || (next.currentTask ?? ''), left > 0 ? (question ? tr('Click to answer in Crewdeck ({n} s)', { n: left }) : tr('Click to approve or deny in Crewdeck ({n} s)', { n: left })) : ''].filter(Boolean).join('\n')
    const n = new Notification(title, {
      body,
      tag: remote ? `approval:${remote.id}` : `${next.id}:${next.status}`,
      icon: '/favicon.svg',
      requireInteraction: left > 0
    })
    n.onclick = () => {
      window.focus()
      navigateTo({ query: { session: next.id } })
      n.close()
    }
  }

  function connect() {
    es?.close()
    es = new EventSource('/api/stream')
    es.onopen = () => {
      live.value.connected = true
      retry = 1000
      snapshot()
    }
    es.onerror = () => {
      live.value.connected = false
      es?.close()
      setTimeout(connect, retry)
      retry = Math.min(retry * 2, 15_000)
    }
    es.addEventListener('session', (e) => {
      const s = JSON.parse((e as MessageEvent).data) as SessionView
      const prev = live.value.sessions[s.id]
      live.value.sessions = { ...live.value.sessions, [s.id]: s }
      live.value.lastEventAt = Math.max(live.value.lastEventAt ?? 0, s.lastEventAt)
      live.value.lastUpdateAt = Date.now()
      notify(prev, s)
      sounds.onChange(prev, s)
      // keep the approvals badge in step without a round trip
      if ((prev?.status === 'needs_approval') !== (s.status === 'needs_approval')) {
        live.value.openApprovals = Math.max(0, live.value.openApprovals + (s.status === 'needs_approval' ? 1 : -1))
      }
    })
    es.addEventListener('event', (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as ActivityEvent
      if (live.value.events.some(x => x.id === ev.id)) return
      // Subagent tool calls are kept apart (150) so a busy subagent can't push older events out.
      const all = [ev, ...live.value.events]
      const isTool = (x: ActivityEvent) => x.kind === 'tool.started'
      live.value.events = [...all.filter(x => !isTool(x)).slice(0, 300), ...all.filter(isTool).slice(0, 150)].sort((a, b) => b.ts - a.ts || b.id - a.id)
      if (ev.kind === 'turn.finished') live.value.today.turns++
      if (ev.kind === 'turn.failed') live.value.today.failures++
    })
  }

  snapshot()
  connect()
  // A page left in the back/forward cache keeps its stream open; Chrome allows only 6 per host,
  // so after a few full page loads the next page's requests hang. Close on leave, reopen on return.
  addEventListener('pagehide', () => { es?.close(); es = null })
  addEventListener('pageshow', (e) => { if (e.persisted) connect() })
  // refresh daily totals and approvals count every minute
  setInterval(snapshot, 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') snapshot()
  })
})
