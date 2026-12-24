<script setup lang="ts">
import type { ChatDiff } from '#shared/types'

// A Write/Edit's change like Claude Code prints it: line numbers, removed lines on red, added on green, context plain.
// Long diffs start folded to their first lines.
const props = defineProps<{ diff: ChatDiff }>()
const FOLD = 40
const open = ref(false)

const rows = computed(() => {
  const out: { no: number | null, sign: string, text: string, gap?: boolean }[] = []
  props.diff.hunks.forEach((h, i) => {
    if (i > 0) out.push({ no: null, sign: '', text: '⋯', gap: true })
    let oldNo = h.oldStart
    let newNo = h.newStart
    for (const l of h.lines) {
      const sign = l[0] === '+' || l[0] === '-' ? l[0] : ' '
      out.push({ no: sign === '-' ? oldNo++ : newNo++, sign, text: l.slice(1) })
      if (sign === ' ') oldNo++
    }
  })
  return out
})
const shown = computed(() => (open.value ? rows.value : rows.value.slice(0, FOLD)))
</script>

<template>
  <div class="mt-1 overflow-x-auto rounded-md border obs-border text-[12px] leading-[1.45]">
    <table class="w-full border-collapse font-mono">
      <tbody>
        <tr
          v-for="(r, i) in shown" :key="i"
          :class="r.sign === '+' ? 'bg-green-500/12 dark:bg-green-400/12' : r.sign === '-' ? 'bg-red-500/12 dark:bg-red-400/12' : ''"
        >
          <td class="w-10 select-none border-r obs-border px-1.5 text-right align-top text-dimmed tnum">{{ r.no ?? '' }}</td>
          <td
            class="w-4 select-none pl-1.5 align-top"
            :class="r.sign === '+' ? 'text-green-700 dark:text-green-400' : r.sign === '-' ? 'text-red-700 dark:text-red-400' : 'text-dimmed'"
            :aria-label="r.sign === '+' ? tr('added') : r.sign === '-' ? tr('removed') : undefined"
          >{{ r.sign.trim() }}</td>
          <td class="whitespace-pre pr-3 align-top" :class="r.gap ? 'text-dimmed' : r.sign === ' ' ? 'text-muted' : 'text-highlighted'">{{ r.text }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="rows.length > FOLD" type="button" class="block w-full border-t obs-border px-2 py-1 text-left text-dimmed hover:text-highlighted" @click="open = !open">
      {{ open ? tr('Show less') : tr('Show all {n} lines', { n: rows.length }) }}
    </button>
    <p v-if="diff.truncated && (open || rows.length <= FOLD)" class="border-t obs-border px-2 py-1 text-dimmed">{{ tr('Only the first 300 lines are shown.') }}</p>
  </div>
</template>
