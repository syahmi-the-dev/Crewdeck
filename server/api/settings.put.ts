import type { ObserverSettings } from '#shared/types'

// Settings turn on approve and reply from the browser, so only the dashboard page may change them.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<Partial<ObserverSettings>>(event)
  const allowed: (keyof ObserverSettings)[] = ['showCost', 'storePrompts', 'unresponsiveMinutes', 'idleMinutes', 'retentionDays', 'backupEvery', 'backupHour', 'backupKeep', 'backupFolder', 'remoteApproval', 'remoteApprovalSeconds', 'remoteApprovalLong', 'replyFromBrowser', 'showDiffs', 'windowsAlerts', 'alertYourTurn', 'reminderMinutes', 'usageWarnPercent', 'trayIcon', 'gitCommits', 'checkUpdates', 'language', 'newChatModel', 'newChatEffort', 'newChatInstructions', 'pricing']
  const patch: Partial<ObserverSettings> = {}
  for (const k of allowed) if (k in (body ?? {})) (patch as any)[k] = (body as any)[k]
  if (patch.backupFolder) patch.backupFolder = codePath(patch.backupFolder)
  return saveSettings(patch)
})
