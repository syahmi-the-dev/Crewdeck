// Windows and macOS notifications from the server, so a waiting session is noticed even when no dashboard window is open or its
// tab is hidden. A toast when a session starts to need the user (Needs approval, Failed; Your turn if chosen), and a
// reminder every `reminderMinutes` while it still waits (at most MAX_REMINDERS per wait). Clicking opens the session (Windows only:
// a macOS notification sent this way cannot carry a link).
import { execFile, spawn } from 'node:child_process'
import type { SessionView } from '#shared/types'
import { NESTED } from '#shared/types'
import { serverText } from '#shared/serverTexts'
import id from '../../app/locales/id.json'
import ms from '../../app/locales/ms.json'
import zhCN from '../../app/locales/zh-CN.json'

const MAX_REMINDERS = 3
// PowerShell's registered app id: lets a plain PowerShell show a toast without installing a shortcut of our own.
const APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'

interface Seen { status: string, since: number, approvalId: string | null, lastAt: number, reminders: number }
const seen = new Map<string, Seen>()

// In the language last chosen in the dashboard (setting `language`; the page itself translates in the browser).
const WORDS: Record<string, Record<string, string>> = { id, ms, 'zh-CN': zhCN }
export const inChosenLanguage = (text: string) => { const w = WORDS[getSettings().language]; return w ? serverText(text, w) : text }
const say = inChosenLanguage

const xml = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!))
// The alert opens the default browser, which may not know the dashboard yet: a ticket signs it in (once, for a day).
function sessionUrl(id: string) {
  const ticket = newTicket(86_400_000)
  return `http://localhost:${process.env.PORT || 4317}/?session=${encodeURIComponent(id)}${ticket ? `&ticket=${ticket}` : ''}`
}

function heading(v: SessionView): string {
  if (v.status === 'needs_approval') return say(v.openApproval?.toolName === 'AskUserQuestion' ? 'Question' : 'Needs approval')
  return say(v.status === 'failed' ? 'Failed' : 'Your turn')
}

// One PowerShell at a time; a toast with the same tag replaces the session's previous one.
let queue = Promise.resolve()
/** A plan limit is nearly used (limits.ts: limitsReached). */
export function warnLimits(list: { name: string, usedPct: number, resetsAt: number }[]) {
  const s = getSettings()
  if (!s.windowsAlerts) return
  for (const { name, usedPct, resetsAt } of list) {
    const time = new Date(resetsAt).toLocaleString(s.language === 'en' ? undefined : s.language, { weekday: name === '5h' ? undefined : 'short', hour: '2-digit', minute: '2-digit' })
    const body = name === '5h' ? `5-hour window · resets ${time}` : name === 'week' ? `This week, all models · resets ${time}` : `This week, ${name} · resets ${time}`
    showToast({ tag: `limit:${name}`, title: say(`Plan limit: ${Math.round(usedPct)}% used`), body: say(body), url: `http://localhost:${process.env.PORT || 4317}/` })
  }
}

/** Windows can be told to show nothing from PowerShell, and then a toast disappears without an error. */
function toastsOff(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  const script = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${APP_ID}').Setting`
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 15_000 }, (err, out) => resolve(!err && /^Disabled/.test(out.trim()))))
}

let shown = { at: 0, on: false }
/** Whether Windows shows our notifications, asked at most once an hour. macOS can't tell, so there it is never sure. */
export function serverAlertsShown(): boolean {
  if (process.platform !== 'win32' || !getSettings().windowsAlerts) return false
  if (Date.now() - shown.at > 3600_000) {
    shown.at = Date.now()
    toastsOff().then((off) => { shown.on = !off })
  }
  return shown.on
}

/** Settings → Test. */
export async function testToast() {
  if (isLinux && !onLinuxPath('notify-send')) throw createError({ statusCode: 409, statusMessage: 'notify-send was not found: install libnotify (the package is called libnotify-bin on Debian and Ubuntu).' })
  const off = await toastsOff()
  shown = { at: Date.now(), on: !off }
  if (off) throw createError({ statusCode: 409, statusMessage: 'Windows hides them: turn on "Windows PowerShell" in Windows Settings → System → Notifications (Crewdeck shows its notifications through it).' })
  showToast({ tag: 'test', title: 'Crewdeck', body: say('Notifications work. Sessions that need you will show up like this.'), url: `http://localhost:${process.env.PORT || 4317}/` })
}

export function showToast(o: { tag: string, title: string, body: string, url: string, sticky?: boolean }) {
  if (isLinux) { notifySend(o.title, o.body.slice(0, 300)).catch(() => {}); return }
  if (isMac) {
    // Shown by osascript; the texts are arguments of the script, never part of it.
    osascript(['on run argv', 'display notification (item 2 of argv) with title (item 1 of argv) subtitle "Crewdeck"', 'end run'], [o.title, o.body.slice(0, 300)]).catch(() => {})
    return
  }
  if (process.platform !== 'win32') return
  const doc = `<toast activationType="protocol" launch="${xml(o.url)}"${o.sticky ? ' scenario="reminder"' : ''}>`
    + `<visual><binding template="ToastGeneric"><text>${xml(o.title)}</text><text>${xml(o.body.slice(0, 300))}</text>`
    + `<text placement="attribution">Crewdeck</text></binding></visual>`
    + `<actions><action content="${xml(say('Open'))}" activationType="protocol" arguments="${xml(o.url)}"/>`
    + `<action content="${xml(say('Dismiss'))}" activationType="system" arguments="dismiss"/></actions></toast>`
  // The XML and tag go in through the environment, so nothing from a session is ever parsed as PowerShell.
  const script = `$ErrorActionPreference='Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml($env:TOD_TOAST_XML)
$t = [Windows.UI.Notifications.ToastNotification]::new($x)
$t.Tag = $env:TOD_TOAST_TAG
$t.Group = 'the-observer'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${APP_ID}').Show($t)`
  queue = queue.then(() => new Promise<void>((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      stdio: 'ignore', windowsHide: true, env: { ...process.env, TOD_TOAST_XML: doc, TOD_TOAST_TAG: o.tag.slice(0, 64) },
    })
    const done = () => { clearTimeout(timer); resolve() }
    const timer = setTimeout(() => { child.kill(); resolve() }, 15_000)
    child.on('exit', done).on('error', done)
  }))
}

function toastFor(v: SessionView, title: string) {
  const what = [v.title, v.statusDetail ? say(v.statusDetail) : v.currentTask].filter(Boolean).join(' · ')
  showToast({ tag: v.id, title, body: what || v.projectName, url: sessionUrl(v.id), sticky: v.status === 'needs_approval' })
}

/** Called with every published session view (reducer: publishSession). */
export function alertOnChange(v: SessionView) {
  const prev = seen.get(v.id)
  if (v.status === 'ended') { seen.delete(v.id); return }
  const approvalId = v.openApproval?.id ?? null
  const changed = !prev || prev.status !== v.status || prev.since !== v.statusSince
  // First sight (server start): the first reminder comes a full interval later, not a burst for every old wait.
  const entry: Seen = changed ? { status: v.status, since: v.statusSince, approvalId, lastAt: prev ? v.statusSince : Date.now(), reminders: 0 } : { ...prev!, approvalId }
  seen.set(v.id, entry)
  // The first sight after a server start is not news; a session already waiting gets its reminders instead.
  if (!prev) return
  const s = getSettings()
  if (!s.windowsAlerts) return
  const wanted = v.status === 'needs_approval' || v.status === 'failed' || (v.status === 'your_turn' && s.alertYourTurn)
  const newApproval = v.status === 'needs_approval' && approvalId !== null && approvalId !== prev.approvalId
  if (!wanted || (!changed && !newApproval)) return
  // Background task updates (Monitor) end and restart a turn every few seconds: toast Your turn only if it lasts 3 s.
  if (v.status === 'your_turn') {
    setTimeout(() => {
      const cur = seen.get(v.id)
      if (cur?.status !== 'your_turn' || cur.since !== v.statusSince) return
      cur.lastAt = Date.now()
      toastFor(v, `${heading(v)} · ${v.projectName}`)
    }, 3000)
    return
  }
  entry.lastAt = Date.now()
  toastFor(v, `${heading(v)} · ${v.projectName}`)
}

/** Timer (every 15 s): remind about sessions still waiting for the user. */
export function remindWaiting(now = Date.now()) {
  const s = getSettings()
  if (!s.windowsAlerts || !s.reminderMinutes) return
  const every = s.reminderMinutes * 60_000
  // Sessions that were already waiting when the server started have not been published yet.
  const waiting = useDb().prepare("SELECT id FROM sessions WHERE status IN ('needs_approval', 'your_turn', 'failed')").all() as { id: string }[]
  for (const { id } of waiting) {
    if (seen.has(id)) continue
    const v = buildSessionView(id)
    if (v && v.source !== NESTED) alertOnChange(v)
  }
  for (const [id, e] of seen) {
    if (e.status !== 'needs_approval' && e.status !== 'failed' && !(e.status === 'your_turn' && s.alertYourTurn)) continue
    if (e.reminders >= MAX_REMINDERS || now - e.lastAt < every) continue
    const v = buildSessionView(id)
    if (!v || isBackgroundProject(v.projectId) || v.status !== e.status) continue
    e.reminders++
    e.lastAt = now
    toastFor(v, say(`Still waiting ${Math.round((now - v.statusSince) / 60_000)} min · ${heading(v)} · ${v.projectName}`))
  }
}

