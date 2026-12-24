<script setup lang="ts">
// The stars of a Crew theme on GitHub; a click opens its repository.
defineProps<{ repo: string, stars: number }>()
</script>

<template>
  <a
    :href="`https://github.com/${repo}`" target="_blank" rel="noopener noreferrer"
    class="shrink-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted tnum hover:text-highlighted hover:bg-elevated"
    :title="tr('Stars on GitHub. Click to open the repository.')"
    :aria-label="trn(stars, '{n} star on GitHub, open the repository', '{n} stars on GitHub, open the repository')"
  ><UIcon name="i-lucide-star" class="size-3.5 text-amber-500" />{{ stars.toLocaleString(dateLocale()) }}</a>
</template>
