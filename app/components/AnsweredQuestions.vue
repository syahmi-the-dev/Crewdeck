<script setup lang="ts">
import type { ChatAnswer } from '#shared/types'

// Claude's questions (AskUserQuestion) after you answered them, kept in the conversation: each question with your
// answer; "All options" shows what else there was to choose.
const props = defineProps<{ answers: ChatAnswer[] }>()
// Several picks come back joined with ", ".
const picked = (a: ChatAnswer, label: string) => a.answer === label || a.answer.split(', ').includes(label)
const hasOptions = computed(() => props.answers.some(a => a.options.length))
</script>

<template>
  <div class="rounded-xl border obs-border text-sm">
    <div class="flex items-center gap-1.5 px-3.5 pt-2.5 text-xs text-muted">
      <UIcon name="i-lucide-message-circle-question" class="size-3.5" />{{ trn(answers.length, 'You answered', 'You answered {n} questions') }}
    </div>
    <details class="group/qa px-3.5 pb-2.5">
      <summary class="list-none" :class="hasOptions ? 'cursor-pointer' : 'pointer-events-none'">
        <span v-for="a in answers" :key="a.question" class="mt-2 block">
          <span class="block text-muted break-words">{{ a.question }}</span>
          <span class="mt-0.5 flex items-start gap-1.5 font-medium text-highlighted"><UIcon name="i-lucide-corner-down-right" class="mt-0.5 size-3.5 shrink-0 text-dimmed" /><span class="min-w-0 whitespace-pre-wrap break-words">{{ a.answer }}</span></span>
        </span>
        <span v-if="hasOptions" class="mt-2 inline-flex items-center gap-1 text-xs text-dimmed hover:text-highlighted">{{ tr('All options') }}<UIcon name="i-lucide-chevron-right" class="size-3 transition-transform group-open/qa:rotate-90" /></span>
      </summary>
      <div v-for="a in answers" :key="a.question" class="mt-2 border-t obs-border pt-2">
        <p v-if="a.header" class="text-xs text-dimmed">{{ a.header }}</p>
        <ul class="mt-1 space-y-1">
          <li v-for="o in a.options" :key="o.label" class="flex items-start gap-1.5" :class="picked(a, o.label) ? 'text-highlighted' : 'text-muted'">
            <UIcon :name="picked(a, o.label) ? 'i-lucide-check' : 'i-lucide-minus'" class="mt-0.5 size-3.5 shrink-0" :aria-label="picked(a, o.label) ? tr('Chosen') : tr('Not chosen')" />
            <span class="min-w-0"><span class="font-medium">{{ o.label }}</span><span v-if="o.description" class="block text-xs text-dimmed">{{ o.description }}</span></span>
          </li>
        </ul>
      </div>
    </details>
  </div>
</template>
