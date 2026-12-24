<script setup lang="ts">
// "(3) Live · Crewdeck": how many sessions wait for you, in the window title, so the taskbar shows it too.
const live = useLive()
const NEEDS_YOU = ['needs_approval', 'your_turn', 'failed', 'unresponsive']
const waiting = computed(() => Object.values(live.value.sessions).filter(s => NEEDS_YOU.includes(s.status)).length)
useHead({ titleTemplate: (t?: string) => (waiting.value ? `(${waiting.value}) ` : '') + (t || 'Crewdeck') })
</script>

<template>
  <UApp>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
