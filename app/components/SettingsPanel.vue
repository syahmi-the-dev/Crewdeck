<script setup lang="ts">
import { version } from '~~/package.json'
import { DEFAULT_SETTINGS, RAW_DAYS, type BackupState, type ObserverSettings } from '#shared/types'

const PRICE_FIELDS = [
  { key: 'input', label: tr('Base input'), step: 0.25 },
  { key: 'output', label: tr('Output'), step: 0.25 },
  { key: 'cacheWrite5m', label: tr('5-min cache write'), step: 0.25 },
  { key: 'cacheWrite1h', label: tr('1-hour cache write'), step: 0.25 },
  { key: 'cacheRead', label: tr('Cache read'), step: 0.01 }
] as const

// Settings, grouped into sections. Shown in the navbar's modal and on /settings.
defineProps<{ closable?: boolean }>()
defineEmits<{ close: [] }>()

const colorMode = useColorMode()
const toast = useToast()
const { data: settings, refresh } = useFetch<ObserverSettings>('/api/settings', { key: 'settings-panel' })
const { data: health } = useFetch<any>('/api/health', { key: 'settings-health' })
const now = useNow()

const form = ref<ObserverSettings | null>(null)
const serverState = useServerState() // kept up to date by UpdateButton.vue
watch(settings, (v) => { if (v) form.value = JSON.parse(JSON.stringify(v)) }, { immediate: true })
const dirty = computed(() => !!form.value && JSON.stringify(form.value) !== JSON.stringify(settings.value))
async function save() {
  try {
    await $fetch('/api/settings', { method: 'PUT', body: form.value })
  } catch (e: any) { // e.g. a backup folder on another computer
    toast.add({ title: tr('Not saved'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
    return
  }
  await refresh()
  toast.add({ title: tr('Settings saved'), icon: 'i-lucide-check', duration: 1800 })
}
function discard() {
  if (settings.value) form.value = JSON.parse(JSON.stringify(settings.value))
}

const notifyPermission = ref<string>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
const chatBubbles = useChatBubbles()
const chatTips = useChatTips()
const thinkingMode = useThinkingMode()
const THINKING_ITEMS = [
  { label: tr('Show all thinking'), value: 'all' },
  { label: tr('Only thinking before a reply to you'), value: 'reply' },
  { label: tr('Hide all thinking'), value: 'none' }
]
const notifyOn = ref(import.meta.client ? localStorage.getItem('observer:notify') !== 'off' : true)
watch(notifyOn, v => localStorage.setItem('observer:notify', v ? 'on' : 'off'))
async function openInBrowser() {
  try { await $fetch('/api/open-browser', { method: 'POST' }) } catch (e: any) {
    useToast().add({ title: tr('Could not open the browser'), description: errorText(e), color: 'error', icon: 'i-lucide-circle-alert' })
  }
}
async function testAlert() {
  try {
    await $fetch('/api/alerts/test', { method: 'POST' })
    toast.add({ title: tr('Test notification sent'), description: tr('It should appear in the corner of the screen.'), icon: 'i-lucide-check', duration: 2500 })
  } catch (e: any) {
    toast.add({ title: tr('Not sent'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
async function askNotify() {
  if (typeof Notification === 'undefined') return
  notifyPermission.value = await Notification.requestPermission()
}
// Backup (server/utils/backup.ts): it goes by the saved settings, so "Back up now" waits until the form is saved.
const { data: backup, refresh: refreshBackup } = useFetch<BackupState>('/api/backup', { key: 'settings-backup' })
const backingUp = ref(false)
const BACKUP_ITEMS = [{ label: tr('Off'), value: 'off' }, { label: tr('Every day'), value: 'day' }, { label: tr('Every week'), value: 'week' }]
const HOUR_ITEMS = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, value: h }))
async function chooseBackupFolder() {
  try {
    const { path } = await $fetch<{ path: string | null }>('/api/folders/pick', { method: 'POST', body: { from: form.value?.backupFolder || backup.value?.folder } })
    if (path && form.value) form.value.backupFolder = path
  } catch (e: any) {
    toast.add({ title: tr('Could not choose a folder'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
async function backUpNow() {
  backingUp.value = true
  try {
    backup.value = await $fetch<BackupState>('/api/backup', { method: 'POST' })
  } catch (e: any) {
    toast.add({ title: tr('No copy made'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    backingUp.value = false
  }
}
const models = useModelItems()
const efforts = useEffortItems(() => form.value?.newChatModel ?? 'last')
const modelItems = computed(() => [{ label: tr('Last model used'), value: 'last' }, ...models.value])
const effortItems = computed(() => [{ label: tr('Last effort used'), value: 'last' }, ...efforts.value])
const themes = [{ value: 'light', label: tr('Light'), icon: 'i-lucide-sun' }, { value: 'dark', label: tr('Dark'), icon: 'i-lucide-moon' }, { value: 'system', label: tr('System'), icon: 'i-lucide-monitor' }]

const sections = [
  { value: 'general', label: tr('General') },
  { value: 'colors', label: tr('Colours') },
  { value: 'shortcuts', label: tr('Shortcuts') },
  { value: 'alerts', label: tr('Alerts') },
  { value: 'remote', label: tr('Remote control') },
  { value: 'timers', label: tr('Status timers') },
  { value: 'data', label: tr('Data') },
  { value: 'cost', label: tr('Cost estimate') },
  { value: 'connection', label: tr('Connection') },
  { value: 'claude', label: 'Claude Code' }
]
const section = ref('general')
watch(section, (v) => { if (v === 'data') refreshBackup() })

// Reset this section. Saved settings go back in the form, so Save decides and Discard undoes it; what this browser keeps is saved at
// once and gets an Undo. The language stays: a reset must not leave someone in a language they can't read.
const SAVED: Record<string, (keyof ObserverSettings)[]> = {
  general: ['newChatModel', 'newChatEffort'],
  alerts: ['windowsAlerts', 'alertYourTurn', 'reminderMinutes', 'usageWarnPercent', 'trayIcon'],
  remote: ['remoteApproval', 'remoteApprovalLong', 'remoteApprovalSeconds', 'replyFromBrowser'],
  timers: ['unresponsiveMinutes', 'idleMinutes', 'gitCommits'],
  data: ['retentionDays', 'backupEvery', 'backupHour', 'backupKeep', 'backupFolder', 'storePrompts', 'showDiffs', 'checkUpdates', 'autoUpdate'],
  cost: ['showCost', 'pricing']
}
const { colors, set: setColors } = useColors()
const hotkeys = useHotkeys()
const here = {
  general: {
    get: () => [colorMode.preference, notifyOn.value, chatBubbles.value, thinkingMode.value, chatTips.value] as const,
    set: ([theme, notify, bubbles, thinking, tips]: readonly [string, boolean, boolean, ThinkingMode, boolean]) => {
      colorMode.preference = theme; notifyOn.value = notify; chatBubbles.value = bubbles; thinkingMode.value = thinking; chatTips.value = tips
    },
    standard: ['system', true, true, 'all', true] as const
  },
  colors: { get: () => colors.value, set: setColors, standard: cleanColors({}) },
  shortcuts: { get: () => ({ ...hotkeys.value }), set: (v: Record<string, string>) => { hotkeys.value = { ...v } }, standard: ALL_DEFAULTS }
} as Record<string, { get: () => any, set: (v: any) => void, standard: any }>
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function ownChanged() {
  const own = here[section.value]
  if (!own) return false
  const now = own.get()
  return Object.keys(own.standard).some(k => !same(now[k], own.standard[k])) || Object.keys(now).some(k => !(k in own.standard))
}
const canReset = computed(() => {
  return ownChanged() || !!form.value && !!SAVED[section.value]?.some(k => !same(form.value![k], DEFAULT_SETTINGS[k]))
})
function resetSection() {
  const standard = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  for (const k of SAVED[section.value] ?? []) (form.value as any)[k] = standard[k]
  const own = here[section.value]
  if (!own || !ownChanged()) return
  const before = own.get()
  own.set(own.standard)
  toast.add({
    title: tr('{section}: back to the defaults', { section: sections.find(s => s.value === section.value)!.label }), icon: 'i-lucide-rotate-ccw', duration: 8000,
    actions: [{ label: tr('Undo'), color: 'neutral', variant: 'outline', onClick: () => own.set(before) }]
  })
}
const whatsNew = useWhatsNewOpen()
</script>

<template>
  <div class="flex flex-col min-h-0 h-[min(720px,90vh)]">
    <div class="flex items-center gap-2 h-12 pl-4 pr-2 border-b obs-border shrink-0">
      <h2 class="text-sm font-semibold text-highlighted">{{ tr('Settings') }}</h2>
      <UButton v-if="closable" class="ml-auto" color="neutral" variant="ghost" size="sm" icon="i-lucide-x" :aria-label="tr('Close settings')" @click="$emit('close')" />
    </div>

    <div class="flex-1 min-h-0 flex flex-col sm:flex-row">
      <div class="sm:w-48 shrink-0 flex sm:flex-col gap-0.5 p-2 border-b sm:border-b-0 sm:border-r obs-border overflow-x-auto" role="tablist" :aria-label="tr('Settings sections')">
        <button
          v-for="t in sections" :key="t.value" type="button" role="tab" :aria-selected="section === t.value"
          class="h-[30px] px-2.5 rounded-md text-[13px] text-left whitespace-nowrap cursor-pointer"
          :class="section === t.value ? 'bg-elevated text-highlighted font-medium' : 'text-muted hover:text-highlighted'"
          @click="section = t.value"
        >{{ t.label }}</button>
      </div>

      <div class="flex-1 min-w-0 overflow-y-auto p-5 text-[13px] sm:min-h-[400px]">
        <!-- General: belongs to this browser, saved at once -->
        <div v-if="section === 'general'" class="space-y-5">
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Language') }}</span>
            <USelect :model-value="language()" :items="LANGUAGES.map(l => ({ label: l.name, value: l.code }))" size="sm" class="w-64" :aria-label="tr('Language')" @update:model-value="v => chooseLanguage(String(v))" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Theme') }}</span>
            <div class="obs-seg" role="radiogroup" :aria-label="tr('Theme')">
              <button v-for="t in themes" :key="t.value" type="button" role="radio" :aria-checked="colorMode.preference === t.value" class="cursor-pointer" @click="colorMode.preference = t.value"><UIcon :name="t.icon" class="size-3.5" />{{ t.label }}</button>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Browser notifications') }}</span>
            <USwitch v-if="notifyPermission === 'granted'" v-model="notifyOn" size="sm" :label="tr('On Needs approval and Failed')" />
            <UButton v-else-if="notifyPermission === 'default'" size="sm" color="neutral" variant="outline" icon="i-lucide-bell" @click="askNotify">{{ tr('Allow notifications') }}</UButton>
            <span v-else class="text-muted">{{ notifyPermission === 'denied' ? tr('Blocked in this browser. Allow them in the site settings for localhost.') : tr('Not supported in this browser.') }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Chat look') }}</span>
            <USwitch v-model="chatBubbles" size="sm" :label="tr('Like Claude Desktop (off: like the Claude Code terminal)')" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr("Claude's thinking") }}</span>
            <USelect v-model="thinkingMode" :items="THINKING_ITEMS" size="sm" class="w-64" :aria-label="tr('Claude\'s thinking')" />
            <span class="text-xs text-dimmed">{{ tr('Display only: Claude thinks (and is billed) the same either way.') }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Tips') }}</span>
            <USwitch v-model="chatTips" size="sm" :label="tr('Show commands worth knowing above the message box')" />
          </div>
          <div v-if="form" class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('New chats start with') }}</span>
            <USelect v-model="form.newChatModel" :items="modelItems" size="sm" class="w-48" :aria-label="tr('Model')" />
            <USelect v-model="form.newChatEffort" :items="effortItems" size="sm" class="w-48" :aria-label="tr('Effort')" />
            <span class="text-xs text-dimmed">{{ tr('Chats you already have keep their own model and effort. More effort uses more tokens.') }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <span class="w-44 text-highlighted">{{ tr('Version') }}</span>
            <span>{{ version }}</span>
            <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-sparkles" @click="whatsNew = true">{{ tr("What's new") }}</UButton>
          </div>
          <ServerRestart />
          <div class="flex flex-wrap items-start gap-3">
            <span class="w-44 text-highlighted pt-1">{{ tr('Another browser') }}</span>
            <div class="flex-1 min-w-0 space-y-1.5">
              <div><UButton size="sm" color="neutral" variant="outline" icon="i-lucide-external-link" @click="openInBrowser">{{ tr('Open in my browser') }}</UButton></div>
              <p class="text-xs text-dimmed">{{ tr('Crewdeck only answers a browser it has signed in. This opens it in your default browser and signs that one in for 30 days.') }}</p>
            </div>
          </div>
          <p class="text-xs text-dimmed">{{ tr("Language, theme, notifications, chat look, thinking and tips belong to this browser and apply at once. Everything else is saved in Crewdeck's database.") }}</p>
        </div>

        <!-- Colours: this browser, saved at once -->
        <ColorSettings v-else-if="section === 'colors'" />

        <!-- Shortcuts: this browser, saved at once -->
        <HotkeySettings v-else-if="section === 'shortcuts'" />

        <!-- Claude Code: read from Claude Code itself, not a saved setting -->
        <ClaudeSetup v-else-if="section === 'claude'" />

        <template v-else-if="form">
          <!-- Alerts -->
          <div v-if="section === 'alerts'" class="space-y-4">
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('{system} notifications', { system: systemName }) }}</div>
                <div class="text-xs text-muted">{{ isMac ? tr('From the server, so they arrive while the dashboard window is minimised or behind others (quitting it stops Crewdeck). Sent on Needs approval and Failed.') : tr('From the server, so they arrive while the dashboard window is minimised or behind others (closing the window stops Crewdeck). Sent on Needs approval and Failed; click one to open the session.') }}</div>
              </div>
              <USwitch v-model="form.windowsAlerts" size="sm" :aria-label="tr('{system} notifications', { system: systemName })" />
            </div>
            <template v-if="form.windowsAlerts">
              <div class="flex items-start gap-4">
                <div class="flex-1 min-w-0">
                  <div class="text-highlighted">{{ tr('Also when a turn finishes') }}</div>
                  <div class="text-xs text-muted">{{ tr('Your turn: Claude is done and waits for your next message.') }}</div>
                </div>
                <USwitch v-model="form.alertYourTurn" size="sm" :aria-label="tr('Also when a turn finishes')" />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="w-56 text-highlighted" for="remind">{{ tr('Remind me again every') }}</label>
                <UInputNumber id="remind" v-model="form.reminderMinutes" :min="0" :max="240" size="sm" class="w-28" />
                <span class="text-muted">{{ tr('minutes while a session still waits (up to 3 times; 0 = off)') }}</span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="w-56 text-highlighted" for="usagewarn">{{ tr('Warn me when a plan limit is at') }}</label>
                <UInputNumber id="usagewarn" v-model="form.usageWarnPercent" :min="0" :max="100" :step="5" size="sm" class="w-28" />
                <span class="text-muted">{{ tr('% used (5-hour window and weekly limits, once each; 0 = off)') }}</span>
              </div>
              <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-bell-ring" @click="testAlert">{{ tr('Send a test notification') }}</UButton>
            </template>
            <div v-if="!isMac" class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('Icon beside the clock') }}</div>
                <div class="text-xs text-muted">{{ tr('An icon beside the clock with the number of chats that need you. It makes no sound and shows nothing on its own. Windows may keep it behind the small arrow: drag it out to always see it.') }}</div>
              </div>
              <USwitch v-model="form.trayIcon" size="sm" :aria-label="tr('Icon beside the clock')" />
            </div>
            <p class="text-xs text-dimmed">{{ tr('Browser notifications (General) come only while a dashboard window is open but not in front, and never together with Windows notifications.') }}</p>
          </div>

          <!-- Remote control -->
          <div v-else-if="section === 'remote'" class="space-y-5">
            <section class="space-y-3">
              <div class="flex items-start gap-4">
                <div class="flex-1 min-w-0">
                  <h3 class="font-semibold text-highlighted">{{ tr('Approve from the browser') }}</h3>
                  <p class="text-muted mt-0.5">{{ tr('Approve once or deny tool calls from Live and Approvals. Approving here never adds a permanent rule.') }}</p>
                </div>
                <USwitch v-model="form.remoteApproval" size="sm" :aria-label="tr('Approve from the browser')" />
              </div>
              <div v-if="form.remoteApproval" class="rounded-md border obs-border bg-[var(--ui-bg)] divide-y divide-[var(--ui-border-muted)]">
                <div class="flex items-center gap-4 px-3 py-2.5">
                  <div class="flex-1 min-w-0">
                    <div class="text-highlighted">{{ tr('IDE and Desktop: wait until answered') }}</div>
                    <div class="text-xs text-muted">{{ tr('Up to 1 hour. Their own prompt shows alongside.') }}</div>
                  </div>
                  <USwitch v-model="form.remoteApprovalLong" size="sm" :aria-label="tr('Wait until answered')" />
                </div>
                <div class="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <label class="flex-1 min-w-48 text-highlighted" for="rwait">{{ form.remoteApprovalLong ? tr('Terminal sessions: wait up to') : tr('Wait for a decision up to') }}</label>
                  <UInputNumber id="rwait" v-model="form.remoteApprovalSeconds" :min="10" :max="300" size="sm" class="w-28" />
                  <span class="text-muted">{{ tr('seconds') }}</span>
                </div>
              </div>
              <details class="text-xs text-muted">
                <summary class="cursor-pointer hover:text-highlighted">{{ tr('How it works') }}</summary>
                <p class="mt-1.5 max-w-prose">{{ tr('When a tool needs permission, the hook waits for Approve once or Deny. In an IDE and the Desktop app the normal prompt shows at the same time and whichever answers first wins. In a terminal session the prompt may only appear after the wait ends, then it is left to the prompt in Claude Code.') }} {{ tr('Needs the hook from') }} <code class="font-mono">node hooks/install.mjs</code> {{ tr('run after this feature was added.') }}</p>
              </details>
            </section>

            <USeparator />

            <section class="space-y-3">
              <div class="flex items-start gap-4">
                <div class="flex-1 min-w-0">
                  <h3 class="font-semibold text-highlighted flex items-center gap-2">{{ tr('Reply from the browser') }} <UBadge color="neutral" variant="outline" size="sm">{{ tr('Experiment') }}</UBadge></h3>
                  <p class="text-muted mt-0.5">{{ tr('Adds a reply box to the session pane. Replies sent while Claude works are queued until the turn ends.') }}</p>
                </div>
                <USwitch v-model="form.replyFromBrowser" size="sm" :aria-label="tr('Reply from the browser')" />
              </div>
              <details class="text-xs text-muted">
                <summary class="cursor-pointer hover:text-highlighted">{{ tr('How it works') }}</summary>
                <p class="mt-1.5 max-w-prose">{{ tr('When the turn is over (for up to 1 hour), what you send wakes Claude as your next message. You can cancel a queued reply. The reply arrives as a hook note rather than a normal prompt, so Claude Code\'s chat shows it as "Stop hook feedback", not as your message.') }} {{ tr('Needs the hook from') }} <code class="font-mono">node hooks/install.mjs</code> {{ tr('(v4).') }} {{ tr('Applies from the next turn that ends after you turn it on.') }}</p>
              </details>
            </section>
          </div>

          <!-- Status timers -->
          <div v-else-if="section === 'timers'" class="space-y-4">
            <div class="flex flex-wrap items-center gap-2">
              <label class="w-56 text-highlighted" for="unresp">{{ tr('Mark as Unresponsive after') }}</label>
              <UInputNumber id="unresp" v-model="form.unresponsiveMinutes" :min="1" :max="240" size="sm" class="w-28" />
              <span class="text-muted">{{ tr('minutes with no events and no tool running') }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label class="w-56 text-highlighted" for="idle">{{ tr('Move Your turn to Idle after') }}</label>
              <UInputNumber id="idle" v-model="form.idleMinutes" :min="1" :max="1440" size="sm" class="w-28" />
              <span class="text-muted">{{ tr('minutes') }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label class="w-56 text-highlighted" for="gitn">{{ tr('Code panel → Git: list') }}</label>
              <UInputNumber id="gitn" v-model="form.gitCommits" :min="5" :max="500" size="sm" class="w-28" />
              <span class="text-muted">{{ tr('newest commits of the current branch') }}</span>
            </div>
          </div>

          <!-- Data -->
          <div v-else-if="section === 'data'" class="space-y-4">
            <div class="flex flex-wrap items-center gap-2">
              <label class="w-56 text-highlighted" for="ret">{{ tr('Keep events for') }}</label>
              <UInputNumber id="ret" v-model="form.retentionDays" :min="1" :max="3650" size="sm" class="w-28" />
              <span class="text-muted">{{ tr('days') }}</span>
            </div>
            <p class="text-xs text-dimmed -mt-2">{{ tr('Session summaries and token totals are kept.') }} {{ tr('The full hook data of an event (session panel → Raw events) is kept for {n} days.', { n: RAW_DAYS }) }}</p>
            <section class="space-y-3 rounded-md border obs-border bg-[var(--ui-bg)] p-3">
              <div>
                <h3 class="font-semibold text-highlighted">{{ tr('Backup') }}</h3>
                <p class="text-xs text-muted">{{ tr('A copy of the database: history, analytics and settings. If the computer is off at that time, the copy is made when Crewdeck runs again.') }}</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="w-32 text-highlighted">{{ tr('Make a copy') }}</span>
                <USelect v-model="form.backupEvery" :items="BACKUP_ITEMS" size="sm" class="w-36" :aria-label="tr('Make a copy')" />
                <template v-if="form.backupEvery !== 'off'">
                  <span class="text-muted">{{ tr('at') }}</span>
                  <USelect v-model="form.backupHour" :items="HOUR_ITEMS" size="sm" class="w-24" :aria-label="tr('Time of the backup')" />
                </template>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="w-32 text-highlighted" for="bfolder">{{ tr('Folder') }}</label>
                <UInput id="bfolder" v-model="form.backupFolder" :placeholder="backup?.folder" :title="form.backupFolder || backup?.folder" size="sm" class="flex-1 min-w-48" />
                <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-folder-open" @click="chooseBackupFolder">{{ tr('Choose…') }}</UButton>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="w-32 text-highlighted" for="bkeep">{{ tr('Keep the last') }}</label>
                <UInputNumber id="bkeep" v-model="form.backupKeep" :min="1" :max="30" size="sm" class="w-28" />
                <span class="text-muted">{{ tr('copies (Crewdeck deletes its older ones in this folder)') }}</span>
              </div>
              <p class="text-xs text-dimmed">{{ tr('Another drive also helps when this one breaks. The copies hold your prompts and replies: in a folder that syncs (OneDrive, iCloud) they leave this computer.') }}</p>
              <div class="flex flex-wrap items-center gap-2">
                <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-database-backup" :loading="backingUp || backup?.running" :disabled="dirty" :title="dirty ? tr('Save your changes first') : undefined" @click="backUpNow">{{ tr('Back up now') }}</UButton>
                <span v-if="backup" class="min-w-0 break-all text-xs text-muted">{{ backup.at ? tr('Last copy {ago}: {file} ({size} MB)', { ago: formatAgo(backup.at, now), file: backup.file, size: (backup.size / 1048576).toFixed(1) }) : tr('No copy made yet') }}</span>
              </div>
              <p v-if="backup?.error" class="break-words text-xs text-error">{{ trServer(backup.error) }}</p>
              <details class="text-xs text-muted">
                <summary class="cursor-pointer hover:text-highlighted">{{ tr('Go back to a copy') }}</summary>
                <p class="mt-1.5 max-w-prose">{{ tr('Close Crewdeck. Move observer.db, observer.db-wal and observer.db-shm out of {folder}. Put the copy there, name it observer.db, and open Crewdeck.', { folder: backup?.dataDir ?? '' }) }}</p>
              </details>
            </section>
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('Store prompts') }}</div>
                <div class="text-xs text-muted">{{ tr('Keeps the first 500 characters of each prompt, with secrets masked.') }}</div>
              </div>
              <USwitch v-model="form.storePrompts" size="sm" :aria-label="tr('Store prompts')" />
            </div>
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('Show code changes') }}</div>
                <div class="text-xs text-muted">{{ tr('The conversation shows each file Claude writes or edits as a red/green diff, like Claude Code. Read from the transcript when you open a session, secrets masked, never stored. Off: only line counts.') }}</div>
              </div>
              <USwitch v-model="form.showDiffs" size="sm" :aria-label="tr('Show code changes')" />
            </div>
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('Check for updates') }}</div>
                <div class="text-xs text-muted">{{ tr('At start and once a day, Crewdeck asks GitHub, where it came from, whether there is a newer version. Nothing about your sessions is sent. Installing takes a click (General → Updates), unless the next setting is on.') }}</div>
              </div>
              <USwitch v-model="form.checkUpdates" size="sm" :aria-label="tr('Check for updates')" />
            </div>
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <div class="text-highlighted">{{ tr('Install updates automatically') }}</div>
                <div class="text-xs text-muted">{{ tr('Installs a newer version by itself when no session is working or waiting for an approval; otherwise at the next quiet moment. Only for releases signed with Crewdeck\'s key. It runs the new code on this computer, so it is off unless you turn it on.') }}</div>
                <div v-if="serverState && !serverState.autoUpdate" class="text-xs text-warning">{{ serverState.bundle ? tr('Not available yet: this version does not know Crewdeck\'s release key, so it cannot tell a signed release.') : tr('Not available in a copy made with git clone: an update there is whatever reached its branch, and nothing signs it. Install a release to have it.') }}</div>
              </div>
              <USwitch v-model="form.autoUpdate" size="sm" :disabled="!form.checkUpdates || (!!serverState && !serverState.autoUpdate)" :aria-label="tr('Install updates automatically')" />
            </div>
          </div>

          <!-- Cost -->
          <div v-else-if="section === 'cost'" class="space-y-4">
            <div class="flex items-start gap-4">
              <div class="flex-1 min-w-0">
                <h3 class="font-semibold text-highlighted">{{ tr('API-equivalent cost estimate') }}</h3>
                <p class="text-muted mt-0.5">{{ tr('Shows on Analytics what this usage would cost at API list prices. On a subscription plan this is not what you are billed.') }}</p>
              </div>
              <USwitch v-model="form.showCost" size="sm" :aria-label="tr('Show cost estimate on Analytics')" />
            </div>
            <div v-if="form.showCost" class="grid sm:grid-cols-2 gap-3">
              <div v-for="(p, fam) in form.pricing" :key="fam" class="rounded-md border obs-border p-3">
                <div class="font-medium capitalize text-highlighted">{{ fam }}</div>
                <label v-for="f in PRICE_FIELDS" :key="f.key" class="mt-1.5 flex items-center justify-between text-xs text-muted gap-2">
                  {{ f.label }}
                  <UInputNumber v-model="p[f.key]" :min="0" :step="f.step" :format-options="{ maximumFractionDigits: 3 }" size="xs" class="w-28" />
                </label>
              </div>
            </div>
            <p v-if="form.showCost" class="text-xs text-dimmed">
              {{ tr('USD per million tokens. Defaults are the API list prices of Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5 (prompts up to 100K tokens), read on 14 Dec 2026; older models in a family cost more.') }}
              {{ tr('1-hour cache writes are counted separately for usage recorded since this version.') }}
            </p>
          </div>

          <!-- Connection -->
          <div v-else-if="section === 'connection'" class="space-y-4">
            <dl class="grid grid-cols-[160px_1fr] gap-y-2">
              <dt class="text-muted">{{ tr('Hook token') }}</dt><dd class="text-highlighted">{{ health?.tokenRequired ? tr('Required (set by the installer)') : tr('Not set: any local program can post events') }}</dd>
              <dt class="text-muted">{{ tr('Transcripts') }}</dt><dd class="text-highlighted">{{ health?.transcripts === 'mounted' ? tr('Mounted read-only, token counts available') : health?.transcripts === 'missing' ? tr('Not found. Check {name}', { name: 'CLAUDE_PROJECTS_DIR' }) : tr('Read directly from this machine') }}</dd>
              <dt class="text-muted">{{ tr('Events received') }}</dt><dd class="text-highlighted tnum">{{ formatNumber(health?.eventCount) }}</dd>
              <dt class="text-muted">{{ tr('Last event') }}</dt><dd class="text-highlighted tnum">{{ health?.lastEventAt ? `${formatDateTime(health.lastEventAt)} (${formatAgo(health.lastEventAt, now)})` : tr('none yet') }}</dd>
            </dl>
            <div class="rounded-md border obs-border bg-[var(--ui-bg)] p-3 text-xs text-muted space-y-1">
              <div>{{ tr('Reinstall or update the hook:') }} <code class="font-mono text-highlighted">node hooks/install.mjs</code></div>
              <div>{{ tr('Remove the hook:') }} <code class="font-mono text-highlighted">node hooks/install.mjs --uninstall</code></div>
            </div>
          </div>
        </template>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-t obs-border shrink-0">
      <!-- A link, not Ko-fi's widget script: no outside code may run on this page, it can approve Claude's actions. -->
      <a href="https://ko-fi.com/G2X12D1B8W" target="_blank" rel="noopener noreferrer" class="obs-kofi inline-flex h-7 items-center gap-1.5 rounded-md bg-[#72a4f2] px-2.5 text-xs font-medium text-stone-950 hover:brightness-110">
        <UIcon name="i-lucide-coffee" class="obs-kofi-cup size-3.5" />{{ tr('Support me on Ko-fi') }}
      </a>
      <span v-if="dirty" class="flex items-center gap-1.5 text-xs text-muted"><span class="size-1.5 rounded-[1px] bg-amber-500" />{{ tr('Unsaved changes') }}</span>
      <div class="ml-auto flex flex-wrap gap-2">
        <UButton v-if="here[section] || SAVED[section]" size="sm" color="neutral" variant="ghost" icon="i-lucide-rotate-ccw" :disabled="!canReset" :title="section === 'general' ? tr('Back to the defaults. The language stays.') : tr('Back to the defaults')" @click="resetSection">{{ tr('Reset this section') }}</UButton>
        <UButton v-if="dirty" size="sm" color="neutral" variant="outline" @click="discard">{{ tr('Discard') }}</UButton>
        <UButton size="sm" :disabled="!dirty" icon="i-lucide-save" @click="save">{{ tr('Save changes') }}</UButton>
      </div>
    </div>
  </div>
</template>
