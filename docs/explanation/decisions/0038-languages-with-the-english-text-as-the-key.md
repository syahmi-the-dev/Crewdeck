# 0038. Languages, with the English text as the key

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

Crewdeck's texts were English only, written straight into the components. The owner wants Bahasa Indonesia, Bahasa Melayu and
Simplified Chinese next to English, and friends who don't write code should be able to correct a translation.

## Options considered

1. `@nuxtjs/i18n` with made-up keys (`settings.general.theme`). The usual choice, with routes per language and plural rules we
   don't need, one more dependency, and code in which you can no longer read what the screen says.
2. A small function of our own with made-up keys. No dependency, same unreadable code.
3. A small function of our own with **the English text as the key**: `tr('Pause all')`.

## Decision

Option 3 (`app/utils/i18n.ts`): `tr(text, values)` and `trn(count, one, many)`, and one JSON file per language in `app/locales/`.

- **English needs no file.** A text without a translation shows in English, so a new text never breaks a screen.
- **Changing the language loads the page again.** So `tr()` is a plain lookup and nothing has to follow a change while running.
- **`scripts/i18n.mjs` (part of `npm test`) compares the code with the files:** unused texts, a lost `{name}`, and a text that is not written
  out. Missing translations are counted, not refused.
- The choice belongs to the browser (`observer:language`), like the theme. The default is English, whatever the browser's language.

## Consequences

- Changing an English text drops its translations until someone writes them again. The checker says so.
- Two places with the same English text share one translation. Where that is wrong, make the English texts differ.
- A constant outside a component is made before the language is known, so its text must be a getter.
- Texts the server makes (activity lines, errors) are stored and sent in English and translated when shown: `shared/serverTexts.ts` lists
  them, `{name}` in one matches whatever stood there. So a change of language also changes yesterday's activity. Only desktop
  notifications are worded by the server, in the language last chosen in the dashboard (setting `language`).
- What Claude writes, and refusals that only a wrong API call gets, stay as they are.
