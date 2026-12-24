<script setup lang="ts">
// Navbar "New chat": starts Claude Code in a folder with a first message (server/utils/desk.ts), then opens its panel.
// The last folder, model and effort are kept in this browser. The permission mode starts at "Claude Code default" each
// time: the defaultMode from Claude Code's settings for that folder (server: settingsMode()).
const open = ref(false)
const { open: inspect } = useInspector()
const busy = ref(false)
const error = ref('')

const FALLBACK_MODELS = [
  { label: tr('Default model'), value: 'default' }, { label: 'Opus', value: 'opus' }, { label: 'Sonnet', value: 'sonnet' },
  { label: 'Haiku', value: 'haiku' }, { label: 'Fable', value: 'fable' }
]
const deskModels = useDeskModels()
const MODELS = computed(() => deskModels.value.length ? deskModels.value.filter(m => !m.older) : FALLBACK_MODELS)
const EFFORT_LEVELS = [
  { label: tr('Low'), value: 'low' }, { label: tr('Medium'), value: 'medium' },
  { label: tr('High'), value: 'high' }, { label: tr('Extra high'), value: 'xhigh' }, { label: tr('Max'), value: 'max' }
]
// "Default effort (High)": what Claude Code runs the chosen model at when no effort is given (its settings).
const EFFORTS = computed(() => {
  const def = EFFORT_LEVELS.find(e => e.value === deskModels.value.find(m => m.value === form.model)?.effort)?.label
  return [{ label: def ? tr('Default effort ({effort})', { effort: def }) : tr('Default effort'), value: 'default' }, ...EFFORT_LEVELS]
})
const MODE_LABELS: Record<string, string> = { default: tr('Ask before acting'), acceptEdits: tr('Accept edits'), plan: tr('Plan first'), auto: tr('Auto') }
const settingsMode = ref<string | null>(null)
const MODES = computed(() => [
  { label: settingsMode.value ? tr('Claude Code default ({mode})', { mode: MODE_LABELS[settingsMode.value] ?? settingsMode.value }) : tr('Claude Code default'), value: 'settings' },
  ...Object.entries(MODE_LABELS).map(([value, label]) => ({ label, value }))
])

const form = reactive({ cwd: '', model: 'default', effort: 'default', mode: 'settings', prompt: '', worktree: false })
// What "Claude Code default" means for the chosen folder (its own .claude/settings can differ).
watch(() => form.cwd, async (cwd) => {
  settingsMode.value = null
  try { settingsMode.value = (await $fetch<{ mode: string }>('/api/desk/default-mode', { query: { cwd } })).mode } catch {}
}, { immediate: true })
const projects = ref<{ path: string, name: string }[]>([])
// Every known project: a folder outside them needs the "Allow Claude Code to work in this folder?" step first.
let allProjects: { path: string }[] = []
const folders = useFolderAccess()
async function chooseFolder() {
  error.value = ''
  try {
    const p = await folders.pick(form.cwd || undefined)
    if (p && await folders.allow(p, allProjects)) {
      form.cwd = p
      allProjects.push({ path: p })
    }
  } catch (e: any) { error.value = e?.data?.statusMessage || e?.statusMessage || tr('Could not open the folder dialog') }
}

watch(open, async (v) => {
  if (!v) return
  error.value = ''
  files.value = []
  const saved = JSON.parse(localStorage.getItem('tod-new-chat') || '{}')
  Object.assign(form, { model: saved.model ?? 'default', effort: saved.effort ?? 'default', mode: 'settings', prompt: '' })
  if (!form.cwd) form.cwd = saved.cwd ?? ''
  try {
    const list = await $fetch<{ path: string, name: string }[]>('/api/projects')
    allProjects = list
    projects.value = list.filter(p => p.path && p.path !== 'unknown').slice(0, 8)
    if (!form.cwd && projects.value[0]) form.cwd = projects.value[0].path
  } catch { projects.value = [] }
})

// Files for the first message: the paperclip, pasted, or dragged onto the dialog. Uploaded on Start.
const files = ref<File[]>([])
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
function addFiles(list: FileList | null | undefined) {
  if (!list?.length) return
  const merged = mergeFiles(files.value, list)
  error.value = merged.error ?? ''
  files.value = merged.files
}
function onPaste(e: ClipboardEvent) {
  if (!e.clipboardData?.files.length) return
  e.preventDefault()
  addFiles(e.clipboardData.files)
}
const drop = useFileDrop(addFiles)
const ready = computed(() => !!form.cwd.trim() && (!!form.prompt.trim() || files.value.length > 0))

async function start() {
  if (busy.value || !ready.value) return
  try {
    if (!(await folders.allow(form.cwd.trim(), allProjects))) return
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.statusMessage || tr('Could not add the folder')
    return
  }
  allProjects.push({ path: form.cwd.trim() })
  busy.value = true
  error.value = ''
  try {
    const attachments = await uploadFiles(files.value)
    const { id } = await $fetch<{ id: string }>('/api/desk/start', {
      method: 'POST',
      body: { cwd: form.cwd, prompt: form.prompt, model: form.model === 'default' ? '' : form.model, effort: form.effort === 'default' ? '' : form.effort, mode: form.mode, worktree: form.worktree, attachments }
    })
    localStorage.setItem('tod-new-chat', JSON.stringify({ cwd: form.cwd, model: form.model, effort: form.effort }))
    open.value = false
    inspect(id)
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.statusMessage || e?.message || tr('Could not start Claude Code')
  } finally {
    busy.value = false
  }
}
// "/" lists the commands and skills Claude Code offers in the chosen folder (a short start without a model call).
const prompt = toRef(form, 'prompt')
const promptWrap = useTemplateRef<HTMLElement>('promptWrap')
// That starts Claude Code there, so a new folder needs your permission first, as for the chat itself.
const picker = useCommandPicker(prompt, async () => await folders.allow(form.cwd.trim(), allProjects) ? $fetch('/api/desk/commands', { query: { cwd: form.cwd } }) : [], () => promptWrap.value?.querySelector('textarea'))
watch(() => form.cwd, () => picker.reset())
function onKey(e: KeyboardEvent) {
  if (picker.onKey(e)) return
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); start() }
}
// Projects → a row's New chat button: open with that folder (useNewChat()).
const asked = useNewChat()
watch(asked, (cwd) => {
  if (!cwd) return
  form.cwd = cwd
  open.value = true
  asked.value = null
})
// Templates (this browser): a saved folder, model, effort, mode and first message. A click fills the form.
interface Template { name: string, cwd: string, model: string, effort: string, mode: string, prompt: string }
const TEMPLATES_KEY = 'observer:chat-templates'
const templates = ref<Template[]>([])
onMounted(() => { try { templates.value = JSON.parse(localStorage.getItem(TEMPLATES_KEY) || '[]') } catch { templates.value = [] } })
watch(templates, t => localStorage.setItem(TEMPLATES_KEY, JSON.stringify(t)), { deep: true })
const naming = ref(false)
const templateName = ref('')
function useTemplate(t: Template) {
  Object.assign(form, { cwd: t.cwd, model: t.model, effort: t.effort, mode: t.mode, prompt: t.prompt })
  nextTick(() => promptWrap.value?.querySelector('textarea')?.focus())
}
function saveTemplate() {
  const name = templateName.value.trim()
  naming.value = false
  if (!name) return
  const t: Template = { name, cwd: form.cwd, model: form.model, effort: form.effort, mode: form.mode, prompt: form.prompt }
  const i = templates.value.findIndex(x => x.name.toLowerCase() === name.toLowerCase())
  if (i >= 0) templates.value.splice(i, 1, t)
  else templates.value.push(t)
  templateName.value = ''
}
function removeTemplate(t: Template) {
  templates.value = templates.value.filter(x => x !== t)
}
onHotkey('newChat', () => { open.value = true })
const hotkeys = useHotkeys()
</script>

<template>
  <UButton icon="i-lucide-square-pen" size="sm" color="primary" :title="`${tr('New chat')} (${formatCombo(hotkeys.newChat)})`" @click="open = true">{{ tr('New chat') }}</UButton>
  <UModal v-model:open="open" :title="tr('New chat')" :description="tr('Claude Code starts in this folder, with your normal login, settings, hooks and skills.')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <form class="relative flex flex-col gap-4" @submit.prevent="start" @paste="onPaste" v-on="drop.on">
        <div v-if="drop.over" class="pointer-events-none absolute inset-1 z-30 grid place-items-center rounded-md border-2 border-dashed border-[var(--obs-accent)] bg-[var(--ui-bg)]/85 text-sm font-medium text-highlighted">{{ tr('Drop files to attach them') }}</div>
        <div v-if="templates.length" class="flex flex-wrap items-center gap-1.5 -mb-1">
          <span class="text-xs text-dimmed mr-1">{{ tr('Templates') }}</span>
          <span v-for="t in templates" :key="t.name" class="inline-flex items-center rounded border obs-border text-xs">
            <button type="button" class="px-2 py-0.5 hover:bg-elevated" :title="`${t.cwd}\n${t.prompt.slice(0, 200)}`" @click="useTemplate(t)">{{ t.name }}</button>
            <button type="button" class="px-1 py-0.5 text-dimmed hover:text-highlighted border-l obs-border" :aria-label="tr('Delete template {name}', { name: t.name })" :title="tr('Delete template')" @click="removeTemplate(t)"><UIcon name="i-lucide-x" class="size-3" /></button>
          </span>
        </div>
        <UFormField :label="tr('Project folder')" required>
          <div class="flex gap-2">
            <UInput v-model="form.cwd" class="flex-1" placeholder="C:\Projects\my-app" icon="i-lucide-folder" autocomplete="off" />
            <UButton color="neutral" variant="outline" icon="i-lucide-folder-search" :title="tr('Choose a folder in the system\'s folder dialog')" @click="chooseFolder">{{ tr('Choose…') }}</UButton>
          </div>
          <div v-if="projects.length" class="mt-2 flex flex-wrap gap-1.5">
            <UButton
              v-for="p in projects" :key="p.path" size="xs" :color="form.cwd === p.path ? 'primary' : 'neutral'" variant="outline"
              :title="p.path" @click="form.cwd = p.path"
            >{{ p.name }}</UButton>
          </div>
        </UFormField>
        <AttachmentDrafts v-if="files.length" :files="files" @remove="(i) => { files = files.filter((_, j) => j !== i) }" />
        <div ref="promptWrap" class="relative">
          <UTextarea
            v-model="form.prompt" class="w-full" :rows="4" autoresize :maxrows="14" autofocus
            :placeholder="tr('What should Claude do? (/ for commands and skills)')" :aria-label="tr('First message')" @keydown="onKey"
          />
          <CommandMenu
            v-if="picker.open.value" id="obs-new-cmds" class="absolute inset-x-0 top-full mt-1 z-20" :matches="picker.matches.value" :index="picker.index.value" :loading="picker.loading.value"
            @pick="picker.pick" @hover="(i) => { picker.index.value = i }"
          />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input ref="fileInput" type="file" multiple class="hidden" @change="addFiles(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''">
          <UButton icon="i-lucide-paperclip" size="sm" color="neutral" variant="outline" :title="tr('Attach files or photos (or paste or drag them here)')" @click="fileInput?.click()">{{ tr('Attach') }}</UButton>
          <USelect v-model="form.model" :items="MODELS" size="sm" class="w-44" :aria-label="tr('Model')" />
          <USelect v-model="form.effort" :items="EFFORTS" size="sm" class="w-48" :aria-label="tr('Effort')" />
          <USelect v-model="form.mode" :items="MODES" size="sm" class="w-60" :aria-label="tr('Permission mode')" />
          <UCheckbox v-model="form.worktree" :label="tr('Own git worktree')" size="sm" :title="tr('Claude Code makes a new git worktree for this chat (.claude/worktrees/chat-…, branch worktree-chat-…) so its changes stay apart from your working copy. The folder must be in a git repository. The worktree stays after the chat; remove it with git worktree remove.')" />
          <span class="flex-1" />
          <UInput
            v-if="naming" v-model="templateName" size="sm" class="w-40" :placeholder="tr('Template name')" :aria-label="tr('Template name')" autofocus
            @keydown.enter.prevent.stop="saveTemplate" @keydown.esc.prevent.stop="naming = false" @blur="saveTemplate"
          />
          <UButton v-else size="sm" color="neutral" variant="ghost" icon="i-lucide-bookmark-plus" :disabled="!form.cwd.trim()" :title="tr('Save the folder, model, effort, mode and message as a template (this browser)')" @click="naming = true">{{ tr('Save as template') }}</UButton>
          <span class="text-xs text-dimmed">{{ tr('Enter to start · Shift+Enter new line') }}</span>
          <UButton type="submit" icon="i-lucide-send-horizontal" :loading="busy" :disabled="!ready">{{ tr('Start') }}</UButton>
        </div>
        <p v-if="error" class="text-sm text-red-700 dark:text-red-400" role="alert">{{ error }}</p>
      </form>
    </template>
  </UModal>
</template>
