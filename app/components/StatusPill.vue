<script setup lang="ts">
import type { AgentStatus, SessionStatus } from '#shared/types'

const props = withDefaults(defineProps<{ status: SessionStatus | AgentStatus, kind?: 'session' | 'agent', size?: 'sm' | 'xs' }>(), { kind: 'session', size: 'sm' })
const meta = computed(() => (props.kind === 'agent' ? AGENT_STATUS[props.status as AgentStatus] : SESSION_STATUS[props.status as SessionStatus]) ?? SESSION_STATUS.idle)
</script>

<template>
  <!-- Outlined, not filled: the label and icon carry the status, colour only supports it. -->
  <span
    class="inline-flex items-center gap-1.5 rounded-sm border border-current/30 font-medium whitespace-nowrap obs-transition"
    :class="[meta.text, size === 'xs' ? 'h-5 px-1.5 text-[11px]' : 'h-[22px] px-2 text-xs']"
  >
    <UIcon :name="meta.icon" :class="[size === 'xs' ? 'size-3' : 'size-3.5', meta.pulse ? 'obs-pulse' : '']" aria-hidden="true" />
    {{ meta.label }}
  </span>
</template>
