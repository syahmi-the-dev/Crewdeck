// What the icon beside the Windows clock shows (scripts/tray.ps1), told to the launcher whenever it changes. Through the
// channel between the two processes, not over the port: there the launcher would have to send its key every time.
import { NEEDS_YOU, type SessionStatus } from '#shared/types'

function trayShows() {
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
}

export default defineNitroPlugin(() => {
  if (process.platform !== 'win32' || !process.send) return // not started by the launcher
  let last = ''
  setInterval(() => {
    const tray = trayShows()
    if (JSON.stringify(tray) === last || !process.connected) return
    last = JSON.stringify(tray)
    process.send!({ tray })
  }, 3000).unref()
})
