<script setup lang="ts">
// Deep link for Settings. The same panel opens as a modal from the navbar on every page.
useHead({ title: `${tr('Settings')} · Crewdeck` })
</script>

<template>
  <div class="px-4 sm:px-6 py-6 max-w-[900px] mx-auto">
    <div class="obs-card overflow-hidden">
      <SettingsPanel />
    </div>
  </div>
</template>
