// Copies of the database (Settings → Data → Backup). SQLite makes the copy itself, in small steps while Crewdeck goes on.
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupState, ObserverSettings } from '#shared/types'

/** Kept in the settings table (key `backup`). `names`: the copies we made; only these are ever deleted. */
interface Saved { at: number, file: string, size: number, error: string, names: string[] }
let running: Promise<BackupState> | null = null
let triedAt = 0

function saved(): Saved {
  const none = { at: 0, file: '', size: 0, error: '', names: [] }
  const row = useDb().prepare('SELECT value FROM settings WHERE key = ?').get('backup') as { value: string } | undefined
  try { return { ...none, ...JSON.parse(row?.value ?? '{}') } } catch { return none }
}

export const defaultBackupFolder = () => join(dataDir(), 'backups')

export function backupState(): BackupState {
  const { at, file, size, error } = saved()
  return { at, file, size, error, running: !!running, folder: defaultBackupFolder(), dataDir: dataDir() }
}

/** Is there no copy since the chosen hour last came round (a week: for the last 7 days)? A PC that was off then catches up. */
export function backupDue(last: number, s: Pick<ObserverSettings, 'backupEvery' | 'backupHour'>, now = new Date()): boolean {
  if (s.backupEvery === 'off') return false
  const slot = new Date(now)
  slot.setHours(s.backupHour, 0, 0, 0)
  if (slot > now) slot.setDate(slot.getDate() - 1)
  if (s.backupEvery === 'week') slot.setDate(slot.getDate() - 6)
  return last < slot.getTime()
}

/** Every few minutes. After a failure (drive not plugged in, disk full) it tries again after an hour. */
export function autoBackup() {
  if (Date.now() - triedAt > 3600_000 && backupDue(saved().at, getSettings())) void backupNow()
}

/** Makes one copy, then deletes the oldest of our copies in that folder. Never rejects: `error` says what went wrong. */
export function backupNow(): Promise<BackupState> {
  triedAt = Date.now()
  running ??= copy().finally(() => { running = null }).then(backupState)
  return running
}

async function copy() {
  const before = saved()
  const { backupFolder, backupKeep } = getSettings()
  const folder = backupFolder || defaultBackupFolder()
  let next: Saved
  try {
    codePath(folder) // again: a link may lead to another computer by now
    mkdirSync(folder, { recursive: true })
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const name = `crewdeck-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.db`
    const part = join(folder, 'crewdeck-copying.tmp')
    try {
      rmSync(part, { force: true })
      await useDb().backup(part)
      renameSync(part, join(folder, name))
    } catch (err) {
      try { rmSync(part, { force: true }) } catch {}
      throw err
    }
    const names = [...before.names.filter(n => existsSync(join(folder, n))), name]
    while (names.length > backupKeep) {
      try { rmSync(join(folder, names[0]!), { force: true }) } catch { break } // in use: next time
      names.shift()
    }
    next = { at: d.getTime(), file: join(folder, name), size: statSync(join(folder, name)).size, error: '', names }
  } catch (err: any) {
    next = { ...before, error: `No copy made in ${folder}: ${err.statusMessage ?? (err.code === 'ENOENT' ? 'Folder not found' : err.message)}` }
    console.error('[observer] backup failed', next.error)
  }
  useDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('backup', JSON.stringify(next))
}
