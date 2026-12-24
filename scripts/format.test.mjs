// The words for a folded run of tool calls (app/utils/format.ts).
import assert from 'node:assert/strict'
import { showHidden, toolsSummary } from '../app/utils/format.ts'

const t = (name, file_path) => ({ name, input: file_path ? { file_path } : {} })
assert.equal(toolsSummary([t('Bash'), t('PowerShell'), t('Read', 'a.ts')]), 'Ran 2 commands, read a file')
// The same file read twice is one file.
assert.equal(toolsSummary([t('Read', 'a.ts'), t('Read', 'a.ts'), t('Read', 'b.ts')]), 'Read 2 files')
// MCP tools count per server; an unknown tool goes by its name.
assert.equal(toolsSummary([t('mcp__pw__click'), t('mcp__pw__type'), t('ToolSearch')]), 'Used pw ×2, used ToolSearch')
assert.equal(showHidden('rm\u202E x\r\n\ty\r👩‍💻'), 'rm⟨U+202E⟩ x\r\n\ty⟨U+000D⟩👩‍💻')
console.log('format: ok')
