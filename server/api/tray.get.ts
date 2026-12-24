import { NEEDS_YOU, type SessionStatus } from '#shared/types'

// What the icon beside the Windows clock shows (scripts/tray.ps1); the launcher asks every few seconds.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const status = useDb().prepare('SELECT status FROM sessions WHERE id = ?').pluck()
  const waiting = liveSessionIds().filter(id => NEEDS_YOU.includes(status.get(id) as SessionStatus)).length
  const say = inChosenLanguage
  return {
    on: getSettings().trayIcon,
    waiting,
    tip: say(waiting === 0 ? 'Crewdeck: nothing waits for you' : waiting === 1 ? 'Crewdeck: 1 chat needs you' : `Crewdeck: ${waiting} chats need you`),
    open: say('Open Crewdeck'),
    quit: say('Quit Crewdeck (stops its chats)'),
  }
})
