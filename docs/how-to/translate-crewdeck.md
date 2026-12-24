# Translate Crewdeck

**Goal:** correct a translation, translate new texts, or add a language. Why it works this way:
[ADR 0038](../explanation/decisions/0038-languages-with-the-english-text-as-the-key.md).

## Correct a translation

Open the file of the language in `app/locales/` (`id.json`, `ms.json`, `zh-CN.json`). Left is the English text, right is what people see:

```json
"Pause all": "Jeda semua"
```

Change the right side only. Keep every `{name}` in it: Crewdeck puts a number or a name there. Then run `node scripts/i18n.mjs`.

## Write a new text in the code

| Where | How |
|---|---|
| In a template | `{{ tr('Pause all') }}`, `:title="tr('Pause all')"` |
| With a value | `tr('Reset in {time}', { time })` |
| With a count | `trn(n, '{n} new change', '{n} new changes')` |
| A constant outside a component | a getter: `{ get label() { return tr('Failed') } }` |

- Write the text out inside `tr()`. A variable or a template string can't be found by the checker, and it refuses them.
- A text the server writes (`statusMessage`, an activity line, a status) stays plain English there: add it to `shared/serverTexts.ts`,
  with `{name}` where something is filled in, and show it with `trServer()`, an error with `errorText()`.
- Translate whole sentences, never pieces glued together: other languages have another word order.
- Don't translate what the code compares, stores or sends, commands, paths, or product names (Claude Code, Crewdeck, hook, token).

Then:

1. `node scripts/i18n.mjs --write` adds the new texts, empty, to every language file and takes unused ones out.
2. Fill in the translations. An empty one shows in English.
3. `node scripts/i18n.mjs` says what is still wrong or missing.

## Add a language

1. Copy a file in `app/locales/` to `<code>.json` (a code such as `ja` or `pt-BR`) and translate it.
2. Add the code and the language's own name to `LANGUAGES`, and the file to `FILES`, in `app/utils/i18n.ts`, and to `WORDS` in
   `server/utils/alerts.ts` (desktop notifications).
3. Look at Settings → General and Live in that language: longer words must not break the layout.

## Words to use

| English | Bahasa Indonesia | Bahasa Melayu | 简体中文 |
|---|---|---|---|
| session | sesi | sesi | 会话 |
| agent, subagent | agen, subagen | ejen, subejen | 智能体、子智能体 |
| approval | persetujuan | kelulusan | 批准 |
| turn | giliran | giliran | 回合 |
| project | proyek | projek | 项目 |
| chat | obrolan | sembang | 聊天 |
| settings | pengaturan | tetapan | 设置 |
| command | perintah | arahan | 命令 |
| message | pesan | mesej | 消息 |
| update | pembaruan | kemas kini | 更新 |
