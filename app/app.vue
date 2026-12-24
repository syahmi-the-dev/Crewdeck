<script setup lang="ts">
import * as uiLocales from '@nuxt/ui/locale'

// "(3) Live · Crewdeck": how many sessions wait for you, in the window title, so the taskbar shows it too.
const live = useLive()
const NEEDS_YOU = ['needs_approval', 'your_turn', 'failed', 'unresponsive']
const waiting = computed(() => Object.values(live.value.sessions).filter(s => NEEDS_YOU.includes(s.status)).length)
// Nuxt UI's own words (Close, Search…).
const uiLocale = Object.values(uiLocales).find(l => l.code.toLowerCase() === language().toLowerCase()) ?? uiLocales.en
useHead({ htmlAttrs: { lang: language() }, titleTemplate: (t?: string) => (waiting.value ? `(${waiting.value}) ` : '') + (t || 'Crewdeck') })
</script>

<template>
  <UApp :locale="uiLocale">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
