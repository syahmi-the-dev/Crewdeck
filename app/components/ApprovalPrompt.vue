<script setup lang="ts">
// The full approval prompt, laid out like Claude Code's own dialog but in one column:
// question, then the preview, then the options, then Submit. Two kinds:
//  - AskUserQuestion: Claude's questions with their options (+ Other); answers go back to Claude.
//  - ExitPlanMode: Claude's plan, rendered; start building / keep planning (with what to change).
//  - any other tool: approve once / deny / deny and tell Claude what to do instead. Every field of the request is shown,
//    not masked: what you approve is what runs.
// Answerable only while the hook waits (approval.until); otherwise read-only.
// In a box of limited height (session panel) the text scrolls (for a question, its options too) and Submit stays in
// view. A tall command or plan starts collapsed.
import type { OpenApproval } from '#shared/types'

interface Opt { label: string, description?: string, preview?: string }
interface Q { question: string, header?: string, options: Opt[], multiSelect?: boolean }

const props = defineProps<{ approval: OpenApproval }>()
const now = useNow()
const live = useLive()
const toast = useToast()

const left = computed(() => props.approval.until ? Math.max(0, Math.ceil((props.approval.until - now.value - (live.value.serverOffset ?? 0)) / 1000)) : 0)
const answerable = computed(() => left.value > 0)
// The whole request (the live data has a masked, shortened copy). Without it nothing can be approved from here.
const full = ref<{ input: Record<string, any>, hash: string } | null>(null)
const missing = ref('')
watch(() => props.approval.id, async (id) => {
  full.value = null
  missing.value = ''
  if (!props.approval.until) return
  try {
    const r = await $fetch<{ input: Record<string, any>, hash: string }>(`/api/approvals/${id}/input`)
    if (props.approval.id === id) full.value = r
  } catch (err: any) {
    if (props.approval.id === id) missing.value = err?.data?.statusMessage ?? tr('The whole request could not be read. Approve it in Claude Code, or deny it here.')
  }
}, { immediate: true })
const input = computed(() => full.value?.input ?? props.approval.input ?? {})
const questions = computed<Q[]>(() => props.approval.toolName === 'AskUserQuestion' && Array.isArray(input.value.questions) ? input.value.questions : [])
const isQuestion = computed(() => questions.value.length > 0)
// The asking agent rates its request in AskUserQuestion's metadata.source as "risk:<level>|<reason>" (global CLAUDE.md rule).
const risk = computed(() => {
  const m = /^risk:\s*([a-z ]+?)\s*(?:\|\s*(.*))?$/i.exec(String(input.value.metadata?.source ?? ''))
  return m ? { level: (m[1] ?? '').toLowerCase(), reason: (m[2] ?? '').trim() } : null
})

// ---- question state (per question index) ----
const OTHER = '\u0000other'
const picked = ref<string[][]>([])
const other = ref<string[]>([])
watch([() => props.approval.id, full], () => {
  picked.value = questions.value.map(() => [])
  other.value = questions.value.map(() => '')
}, { immediate: true })

// Several questions: one tab each (header, ✓ once answered), like Claude Code. Picking an option of a single-choice
// question moves on to the next unanswered one; Submit stays below every tab.
const tab = ref(0)
watch(() => props.approval.id, () => { tab.value = 0 })
const tabbed = computed(() => questions.value.length > 1)
function toggle(qi: number, label: string) {
  const q = questions.value[qi]!
  const cur = picked.value[qi] ?? []
  picked.value[qi] = q.multiSelect ? (cur.includes(label) ? cur.filter(l => l !== label) : [...cur, label]) : [label]
  if (tabbed.value && !q.multiSelect && label !== OTHER) {
    const n = questions.value.length
    const next = [...Array(n).keys()].map(i => (qi + 1 + i) % n).find(i => i !== qi && !answerFor(i))
    if (next !== undefined) setTimeout(() => { tab.value = next }, 150)
  }
}
function tabKey(e: KeyboardEvent) {
  const n = questions.value.length
  if (e.key === 'ArrowRight') tab.value = (tab.value + 1) % n
  else if (e.key === 'ArrowLeft') tab.value = (tab.value + n - 1) % n
  else return
  e.preventDefault()
  nextTick(() => (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}
/** The preview of the picked option (else the first). Not the hovered one: a preview of another
 *  height moves the options under the pointer, which flips the hover back and forth. */
function previewFor(qi: number) {
  const q = questions.value[qi]!
  if (!q.options?.some(o => o.preview)) return null
  const i = q.options.findIndex(o => picked.value[qi]?.includes(o.label))
  return q.options[i >= 0 ? i : 0]?.preview ?? ''
}
/** Room for the tallest preview, so switching options doesn't move what is below. */
function previewMinHeight(qi: number) {
  const lines = Math.max(...questions.value[qi]!.options.map(o => (o.preview ? o.preview.split('\n').length : 1)))
  return { minHeight: `min(18rem, calc(${lines} * 1lh + 1.5rem))` }
}
function answerFor(qi: number): string | null {
  const parts = (picked.value[qi] ?? []).map(l => (l === OTHER ? other.value[qi]?.trim() : l)).filter(Boolean)
  return parts.length ? parts.join(', ') : null
}
const allAnswered = computed(() => questions.value.every((_, i) => answerFor(i)))
const unanswered = computed(() => questions.value.flatMap((q, i) => (answerFor(i) ? [] : [q.header || tr('question {n}', { n: i + 1 })])))

// ---- tool state ----
const isPlan = computed(() => props.approval.toolName === 'ExitPlanMode' && typeof input.value.plan === 'string')
const toolOptions = computed(() => isPlan.value
  ? [
      { value: 'allow', label: tr('Yes, start building'), description: tr('Claude leaves plan mode and works through this plan.') },
      { value: 'tell', label: tr('No, keep planning'), description: tr('Tell Claude what to change; it stays in plan mode and comes back with a new plan.') },
      { value: 'deny', label: tr('No'), description: tr('Claude stays in plan mode.') }
    ] as const
  : [
      { value: 'allow', label: tr('Yes, approve once'), description: tr('Run it this time. Claude Code asks again next time.') },
      { value: 'deny', label: tr('No'), description: tr('Claude is told you denied it and carries on.') },
      { value: 'tell', label: tr('No, and tell Claude what to do instead'), description: tr('Your words are sent to Claude with the denial.') }
    ] as const)
const choice = ref<'allow' | 'deny' | 'tell' | null>(null)
const message = ref('')
watch(() => props.approval.id, () => { choice.value = null; message.value = '' })
const toolTitle = computed(() => {
  if (isPlan.value) return tr('Claude has a plan. Ready to start?')
  const t = props.approval.toolName
  if (t == null) return tr('Claude wants to use a tool')
  return tr('Claude wants to use {tool}', { tool: t.startsWith('mcp__') ? t.split('__').slice(1).join(' · ') : t })
})
// Every field but the plan (rendered above) and Claude's own description (below).
const fields = computed(() => {
  const list = Object.entries(input.value).filter(([k]) => k !== 'description' && !(isPlan.value && k === 'plan'))
    .map(([name, v]) => ({ name, text: showHidden(typeof v === 'string' ? v : JSON.stringify(v, null, 2) ?? '') }))
  return list.length || isPlan.value || !props.approval.summary ? list : [{ name: '', text: props.approval.summary }]
})
const plainCommand = computed(() => fields.value.length === 1 && ['', 'command'].includes(fields.value[0]!.name))
// Counted from the text, for a narrow panel (80 characters a line). Only a text that counts as tall is cut, so nothing
// is ever hidden without the button that shows it.
const linesOf = (t: string) => t.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 80)), 0)
const toolLines = computed(() => fields.value.reduce((n, f) => n + linesOf(f.text) + (f.text.length > 60 ? 1 : 0), isPlan.value ? linesOf(input.value.plan) : 0))
const tall = computed(() => toolLines.value > (isPlan.value ? 10 : 6))
const expanded = ref(false)
watch(() => props.approval.id, () => { expanded.value = false })
// Choosing Yes opens what was collapsed: seen before it is sent.
watch(choice, (c) => { if (c === 'allow') expanded.value = true })
const FADE = 'overflow-hidden [mask-image:linear-gradient(black_55%,transparent)]'

// ---- submit ----
const busy = ref(false)
const canSubmit = computed(() => answerable.value && !busy.value && (isQuestion.value ? full.value && allAnswered.value : choice.value && (choice.value !== 'allow' || full.value) && (choice.value !== 'tell' || message.value.trim())))
async function submit() {
  if (!canSubmit.value) return
  busy.value = true
  const body = isQuestion.value
    ? { behavior: 'allow', seen: full.value?.hash, answers: Object.fromEntries(questions.value.map((q, i) => [q.question, answerFor(i)!])) }
    : choice.value === 'allow' ? { behavior: 'allow', seen: full.value?.hash } : { behavior: 'deny', ...(choice.value === 'tell' ? { message: message.value } : {}) }
  try {
    await $fetch(`/api/approvals/${props.approval.id}/decide`, { method: 'POST', body })
    toast.add({ title: isQuestion.value ? tr('Answer sent') : body.behavior === 'allow' ? tr('Approved') : tr('Denied'), description: tr('Sent to Claude Code.'), icon: 'i-lucide-check', duration: 1800 })
  } catch (err: any) {
    toast.add({ title: tr('Not sent'), description: err?.data?.statusMessage ?? err?.statusMessage ?? tr('The request is no longer waiting. Answer it in Claude Code.'), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    busy.value = false
  }
}

const row = 'flex items-start gap-3 rounded-lg px-3 py-2.5 border transition-colors'
const rowOn = 'border-[var(--obs-accent)] bg-[var(--obs-accent-soft)]'
const rowOff = 'border-transparent hover:bg-elevated/70'
</script>

<template>
  <div class="flex flex-col gap-3" @click.stop>
    <div class="min-h-0 overflow-y-auto space-y-4">
    <p v-if="!answerable" class="flex items-start gap-2 rounded-lg bg-elevated px-3 py-2 text-xs text-muted">
      <UIcon name="i-lucide-info" class="size-3.5 mt-0.5 shrink-0" />
      <!-- No tool name: the prompt arrived only as a Notification (no PermissionRequest hook ran, e.g. Claude Code asking
           to allow a command its auto mode blocked), so no hook waits for a browser answer whatever the settings. -->
      <span v-if="!approval.toolName">
        {{ tr('Read-only here: answer this in Claude Code. Claude Code sent only a notification for this prompt (no permission hook ran, for example when it asks to allow a command its auto mode blocked), so nothing waits for an answer from the browser.') }}
      </span>
      <span v-else>
        {{ isQuestion
          ? tr('Read-only here: answer this in Claude Code. The browser can answer only while the hook waits for it: with Settings → Approve from the browser on, until its wait time runs out, and for questions the hook installed by the current node hooks/install.mjs.')
          : tr('Read-only here: answer this in Claude Code. The browser can answer only while the hook waits for it: with Settings → Approve from the browser on, until its wait time runs out.') }}
      </span>
    </p>
    <p v-else-if="missing" role="alert" class="flex items-start gap-2 rounded-lg border border-amber-500/50 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
      <UIcon name="i-lucide-triangle-alert" class="size-3.5 mt-0.5 shrink-0" />{{ missing }}
    </p>
    <!-- Questions -->
    <template v-if="isQuestion">
      <div v-if="tabbed" class="flex flex-wrap gap-1 border-b obs-border pb-2" role="tablist" :aria-label="tr('Questions')" @keydown="tabKey">
        <button
          v-for="(q, qi) in questions" :key="qi" type="button" role="tab" :aria-selected="tab === qi" :aria-controls="`q-${approval.id}-panel-${qi}`" :tabindex="tab === qi ? 0 : -1"
          class="h-7 px-2.5 rounded-md border text-xs inline-flex items-center gap-1.5 cursor-pointer max-w-56"
          :class="tab === qi ? 'border-[var(--obs-accent)] bg-[var(--obs-accent-soft)] text-highlighted font-medium' : 'border-transparent text-muted hover:text-highlighted'"
          :title="q.question" @click="tab = qi"
        >
          <UIcon :name="answerFor(qi) ? 'i-lucide-circle-check' : 'i-lucide-circle'" class="size-3.5 shrink-0" :class="answerFor(qi) ? 'text-[var(--obs-accent)]' : ''" />
          <span class="truncate">{{ q.header || tr('Question {n}', { n: qi + 1 }) }}</span>
        </button>
      </div>
      <section v-for="(q, qi) in questions" v-show="!tabbed || tab === qi" :id="`q-${approval.id}-panel-${qi}`" :key="qi" :role="tabbed ? 'tabpanel' : undefined" class="space-y-3">
        <div class="flex items-start gap-2">
          <span v-if="q.header && !tabbed" class="shrink-0 mt-0.5 rounded-md bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-muted">{{ q.header }}</span>
          <p class="text-sm font-semibold text-highlighted whitespace-pre-line">{{ q.question }}</p>
        </div>
        <pre v-if="previewFor(qi) !== null" class="max-h-72 overflow-auto rounded-lg border obs-border bg-elevated/60 p-3 text-xs font-mono text-highlighted whitespace-pre" :style="previewMinHeight(qi)">{{ previewFor(qi) || tr('No preview for this option.') }}</pre>
        <div class="space-y-1" role="radiogroup" :aria-label="q.question" :class="answerable ? '' : 'opacity-55'">
          <label
            v-for="o in q.options"
            :key="o.label"
            :class="[row, picked[qi]?.includes(o.label) ? rowOn : rowOff, answerable ? 'cursor-pointer' : 'cursor-default']"
          >
            <input :type="q.multiSelect ? 'checkbox' : 'radio'" :name="`q-${approval.id}-${qi}`" class="mt-1 size-4 accent-[var(--obs-accent)]" :checked="picked[qi]?.includes(o.label)" :disabled="!answerable" @change="toggle(qi, o.label)">
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-highlighted">{{ o.label }}</span>
              <span v-if="o.description" class="block text-xs text-muted mt-0.5">{{ o.description }}</span>
            </span>
          </label>
          <label :class="[row, picked[qi]?.includes(OTHER) ? rowOn : rowOff, answerable ? 'cursor-pointer' : 'cursor-default']">
            <input :type="q.multiSelect ? 'checkbox' : 'radio'" :name="`q-${approval.id}-${qi}`" class="mt-1 size-4 accent-[var(--obs-accent)]" :checked="picked[qi]?.includes(OTHER)" :disabled="!answerable" @change="toggle(qi, OTHER)">
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-highlighted">{{ tr('Other') }}</span>
              <UTextarea v-if="picked[qi]?.includes(OTHER)" v-model="other[qi]" :rows="2" autoresize :placeholder="tr('Type your answer')" class="mt-1.5 w-full" :disabled="!answerable" />
            </span>
          </label>
        </div>
      </section>
      <p
        v-if="risk" role="note"
        class="flex items-start gap-2 rounded-md border px-3 py-2 text-sm"
        :class="risk.level === 'low' ? 'border-default text-muted' : risk.level === 'medium' ? 'border-amber-500/50 text-amber-700 dark:text-amber-300' : 'border-red-500/50 text-red-700 dark:text-red-300'"
      >
        <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
        <span><strong class="font-semibold">{{ tr('Risk level: {level}', { level: risk.level }) }}</strong><template v-if="risk.reason"> — {{ risk.reason }}</template></span>
      </p>
    </template>

    <!-- Any other tool -->
    <template v-else>
      <p class="text-sm font-semibold text-highlighted">{{ toolTitle }}</p>
      <div v-if="isPlan || fields.length" class="rounded-lg border obs-border bg-elevated/60 p-3">
        <div :id="`t-${approval.id}-text`" class="space-y-1.5" :class="!tall ? '' : expanded ? (isPlan ? 'max-h-[60vh] overflow-y-auto' : 'max-h-72 overflow-y-auto') : isPlan ? `max-h-40 ${FADE}` : `max-h-24 ${FADE}`">
          <div v-if="isPlan" class="px-1 text-sm"><Markdown :text="input.plan" /></div>
          <div v-for="f in fields" :key="f.name" :class="f.text.length <= 60 && !f.text.includes('\n') ? 'flex gap-2' : ''">
            <span v-if="!plainCommand" class="shrink-0 text-xs text-muted">{{ f.name }}</span>
            <pre class="min-w-0 text-xs font-mono text-highlighted whitespace-pre-wrap break-all">{{ f.text }}</pre>
          </div>
        </div>
        <button
          v-if="tall" type="button" :aria-expanded="expanded" :aria-controls="`t-${approval.id}-text`"
          class="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-highlighted cursor-pointer" @click="expanded = !expanded"
        >
          <UIcon :name="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3.5" />{{ expanded ? tr('Show less') : isPlan ? tr('Show the whole plan') : tr('Show all of it ({n} lines)', { n: toolLines }) }}
        </button>
        <span v-if="expanded && toolLines > 18" class="ml-2 text-xs text-dimmed">{{ tr('{n} lines: scroll to read the rest', { n: toolLines }) }}</span>
        <p v-if="!isPlan && input.description" class="mt-1.5 text-xs text-muted" :title="tr('Claude\'s own words about it')">{{ input.description }}</p>
      </div>
    </template>
    </div>

    <!-- Outside the scrolling part, one line each: always in view with Submit. -->
    <div v-if="answerable && !isQuestion" class="shrink-0 space-y-0.5" role="radiogroup" :aria-label="toolTitle">
      <label v-for="o in toolOptions" :key="o.value" class="!py-1 cursor-pointer" :class="[row, choice === o.value ? rowOn : rowOff]">
        <input type="radio" :name="`t-${approval.id}`" class="mt-0.5 size-4 accent-[var(--obs-accent)]" :checked="choice === o.value" @change="choice = o.value">
        <span class="min-w-0 flex-1">
          <span class="text-sm font-semibold text-highlighted">{{ o.label }}</span>
          <span class="ml-2 text-xs text-muted">{{ o.description }}</span>
          <UTextarea v-if="o.value === 'tell' && choice === 'tell'" v-model="message" :rows="2" autoresize :placeholder="isPlan ? tr('What should change in the plan?') : tr('What should Claude do instead?')" class="mt-1.5 w-full" />
        </span>
      </label>
    </div>
    <div v-if="answerable" class="shrink-0 flex flex-wrap items-center gap-3">
      <template v-if="answerable">
        <UButton v-if="tabbed && tab < questions.length - 1" color="neutral" variant="outline" trailing-icon="i-lucide-chevron-right" @click="tab++">{{ tr('Next') }}</UButton>
        <UButton :disabled="!canSubmit" :loading="busy" icon="i-lucide-send" @click="submit">{{ isQuestion ? trn(questions.length, 'Submit answer', 'Submit answers') : tr('Submit') }}</UButton>
        <span v-if="isQuestion && unanswered.length && questions.length > 1" class="text-xs font-medium text-amber-700 dark:text-amber-300">{{ tr('Still to answer: {list}', { list: unanswered.join(', ') }) }}</span>
        <span class="text-xs text-muted tnum">{{ tr('{n} s left, then it goes back to the prompt in Claude Code', { n: left }) }}</span>
      </template>
    </div>
  </div>
</template>
