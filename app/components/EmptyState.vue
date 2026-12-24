<script setup lang="ts">
const { data: health } = useFetch('/api/health')
</script>

<template>
  <div class="obs-card p-8">
    <div class="flex items-start gap-4">
      <span class="size-11 rounded-xl bg-[var(--obs-accent-soft)] flex items-center justify-center shrink-0">
        <UIcon name="i-lucide-radar" class="size-6 text-[var(--obs-accent-ink)]" />
      </span>
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-highlighted">{{ tr('No agents reporting yet') }}</h2>
        <p class="text-sm text-muted mt-1">{{ tr('Crewdeck is running. As soon as a Claude Code session sends a hook event, it appears here.') }}</p>
      </div>
    </div>
    <ol class="mt-6 grid gap-3 md:grid-cols-3 text-sm">
      <li class="rounded-xl border obs-border p-4">
        <div class="obs-label">{{ tr('1 · Install the hook') }}</div>
        <code class="mt-2 block text-xs font-mono bg-elevated rounded-md px-2 py-1.5">node hooks/install.mjs</code>
        <p class="mt-2 text-xs text-muted">{{ tr('Run once from the project folder. It updates') }} <span class="font-mono">~/.claude/settings.json</span>.</p>
      </li>
      <li class="rounded-xl border obs-border p-4">
        <div class="obs-label">{{ tr('2 · Start a session') }}</div>
        <p class="mt-2 text-xs text-muted">{{ tr('Open Claude Code in any Antigravity workspace and send a message. Sessions already open report on their next event.') }}</p>
      </li>
      <li class="rounded-xl border obs-border p-4">
        <div class="obs-label">{{ tr('3 · Check the connection') }}</div>
        <p class="mt-2 text-xs text-muted">
          {{ tr('Hook token:') }} <span class="font-medium text-highlighted">{{ health?.tokenRequired ? tr('required') : tr('not set') }}</span><br>
          {{ tr('Transcripts:') }} <span class="font-medium text-highlighted">{{ health?.transcripts ?? '…' }}</span><br>
          {{ tr('Events received:') }} <span class="font-medium text-highlighted tnum">{{ health?.eventCount ?? 0 }}</span>
        </p>
      </li>
    </ol>
  </div>
</template>
