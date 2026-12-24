import type { SessionView } from '#shared/types'

// A sound when a chat starts to need you (switch in the Crew theme window, off until turned on, kept in this browser). The theme that
// acts for the chat may bring its own (`sounds` in theme.json); otherwise a few notes made here.
const NOTES: Record<string, number[]> = { needs_approval: [660, 880], your_turn: [523, 659, 784], failed: [330, 220] } // Hz
const KEY = 'observer:crew-sounds'
let audio: AudioContext | null = null
let last = 0

function notes(state: string) {
  audio ??= new AudioContext()
  audio.resume().catch(() => {})
  NOTES[state]!.forEach((hz, i) => {
    const at = audio!.currentTime + i * 0.13
    const [tone, volume] = [audio!.createOscillator(), audio!.createGain()]
    tone.type = 'triangle'
    tone.frequency.value = hz
    volume.gain.setValueAtTime(0, at)
    volume.gain.linearRampToValueAtTime(0.12, at + 0.015)
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.28)
    tone.connect(volume).connect(audio!.destination)
    tone.start(at)
    tone.stop(at + 0.3)
  })
}

export function useCrewSounds() {
  const { themeFor } = useCrewThemes()
  const on = useState<boolean>('crew-sounds', () => localStorage.getItem(KEY) === 'on')
  function set(v: boolean) {
    on.value = v
    localStorage.setItem(KEY, v ? 'on' : 'off')
    if (v) play('your_turn')
  }
  /** The browser refuses sound until you clicked in the page once: then it stays silent. */
  function play(state: string, chat = '') {
    const theme = themeFor('captain', chat)
    const file = theme?.sounds[state]
    if (!theme || !file) return notes(state)
    const sound = new Audio(`/api/crew-themes/${encodeURIComponent(theme.id)}/${file}?v=${theme.version}`)
    sound.volume = 0.6
    sound.play().then(() => setTimeout(() => sound.pause(), 5000), () => {})
  }
  /** With every live update of a chat (plugins/live.client.ts). */
  function onChange(prev: SessionView | undefined, next: SessionView) {
    if (!on.value || !prev || prev.status === next.status || !NOTES[next.status]) return
    // Background tasks end and restart a turn within seconds: Your turn counts when it lasts, like the notifications.
    setTimeout(() => {
      const now = useLive().value.sessions[next.id]
      if (!on.value || now?.status !== next.status || now.statusSince !== next.statusSince || Date.now() - last < 1500) return
      last = Date.now()
      // One window plays, however many are open.
      navigator.locks.request('observer:crew-sound', { ifAvailable: true }, async (mine) => {
        if (!mine) return
        play(next.status, next.id)
        await new Promise(r => setTimeout(r, 1000))
      })
    }, next.status === 'your_turn' ? 3000 : 0)
  }
  return { on, set, play, onChange }
}
