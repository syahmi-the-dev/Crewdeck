<script setup lang="ts">
defineProps<{ label: string, value: string | number, hint?: string, icon?: string, active?: boolean, clickable?: boolean, tone?: 'default' | 'warn' | 'bad' | 'good' }>()
defineEmits<{ click: [] }>()
</script>

<template>
  <component
    :is="clickable ? 'button' : 'div'"
    :type="clickable ? 'button' : undefined"
    class="text-left rounded-xl px-4 py-3 border transition-colors min-w-0"
    :class="[
      active ? 'border-[var(--obs-accent)] bg-[var(--obs-accent-soft)]' : 'border-transparent',
      clickable ? 'hover:bg-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]' : ''
    ]"
    :aria-pressed="clickable ? !!active : undefined"
    @click="clickable && $emit('click')"
  >
    <div class="flex items-center gap-1.5 text-xs text-muted">
      <UIcon v-if="icon" :name="icon" class="size-3.5" :class="tone === 'warn' ? 'text-amber-500' : tone === 'bad' ? 'text-red-500' : tone === 'good' ? 'text-green-600' : ''" />
      <span class="truncate">{{ label }}</span>
    </div>
    <div class="mt-1 text-[26px] leading-none font-semibold tracking-tight text-highlighted tnum">{{ value }}</div>
    <div v-if="hint" class="mt-1.5 text-[11px] text-dimmed truncate">{{ hint }}</div>
  </component>
</template>
