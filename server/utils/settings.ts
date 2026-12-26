import { DEFAULT_SETTINGS, MAX_INSTRUCTIONS, type ModelPrice, type ObserverSettings } from '#shared/types'
import { useDb } from './db'

let cache: ObserverSettings | null = null

export function getSettings(): ObserverSettings {
  if (cache) return cache
  const row = useDb().prepare('SELECT value FROM settings WHERE key = ?').get('app') as { value: string } | undefined
  let saved: Partial<ObserverSettings> = {}
  try {
    saved = row ? JSON.parse(row.value) : {}
  } catch {}
  cache = { ...DEFAULT_SETTINGS, ...saved, pricing: mergePricing(saved.pricing) }
  return cache
}

// Saved families keep their prices. One saved before cache prices existed (input/output only) is replaced by the new
// defaults, since its numbers were the old defaults for older models.
function mergePricing(saved: unknown): ObserverSettings['pricing'] {
  const out: ObserverSettings['pricing'] = { ...DEFAULT_SETTINGS.pricing }
  if (!saved || typeof saved !== 'object') return out
  for (const [fam, p] of Object.entries(saved as Record<string, any>)) {
    if (!p || typeof p !== 'object' || !('cacheRead' in p)) continue
    const n = (k: keyof ModelPrice) => Math.max(0, Number(p[k]) || 0)
    out[fam] = { input: n('input'), output: n('output'), cacheWrite5m: n('cacheWrite5m'), cacheWrite1h: n('cacheWrite1h'), cacheRead: n('cacheRead') }
  }
  return out
}

export function saveSettings(patch: Partial<ObserverSettings>): ObserverSettings {
  const next = { ...getSettings(), ...patch }
  next.pricing = mergePricing(next.pricing)
  next.unresponsiveMinutes = Math.max(1, Math.min(240, Number(next.unresponsiveMinutes) || 10))
  next.idleMinutes = Math.max(1, Math.min(1440, Number(next.idleMinutes) || 30))
  next.retentionDays = Math.max(1, Math.min(3650, Number(next.retentionDays) || 30))
  next.backupEvery = ['off', 'day', 'week'].includes(next.backupEvery) ? next.backupEvery : 'day'
  next.backupHour = Math.max(0, Math.min(23, Math.round(Number(next.backupHour) || 0)))
  next.backupKeep = Math.max(1, Math.min(30, Math.round(Number(next.backupKeep) || 3)))
  next.backupFolder = typeof next.backupFolder === 'string' ? next.backupFolder.trim() : ''
  next.remoteApproval = next.remoteApproval === true
  next.remoteApprovalLong = next.remoteApprovalLong !== false
  next.replyFromBrowser = next.replyFromBrowser === true
  next.windowsAlerts = next.windowsAlerts !== false
  next.alertYourTurn = next.alertYourTurn === true
  next.reminderMinutes = Math.max(0, Math.min(240, Math.round(Number(next.reminderMinutes) || 0)))
  next.usageWarnPercent = Math.max(0, Math.min(100, Math.round(Number(next.usageWarnPercent) || 0)))
  next.trayIcon = next.trayIcon !== false
  next.gitCommits = Math.max(5, Math.min(500, Math.round(Number(next.gitCommits) || 30)))
  next.checkUpdates = next.checkUpdates !== false
  next.language = /^[a-z]{2}(-[A-Z]{2})?$/.test(String(next.language)) ? next.language : 'en'
  next.newChatModel = /^[\w.[\]-]{1,80}$/.test(String(next.newChatModel)) ? String(next.newChatModel) : 'last'
  next.newChatEffort = ['default', 'low', 'medium', 'high', 'xhigh', 'max'].includes(next.newChatEffort) ? next.newChatEffort : 'last'
  // No NUL: a program can't be started with one in its arguments.
  next.newChatInstructions = typeof next.newChatInstructions === 'string' ? next.newChatInstructions.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_INSTRUCTIONS) : ''
  // Terminal sessions may not show their prompt while the hook waits: keep this short.
  next.remoteApprovalSeconds = Math.max(10, Math.min(300, Number(next.remoteApprovalSeconds) || 60))
  useDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('app', JSON.stringify(next))
  cache = next
  return next
}
