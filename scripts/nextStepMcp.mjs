// The `next_step` tool every New Chat gets (server/utils/desk.ts, --mcp-config): a card at the end of the turn with
// one-click answers, like Claude Desktop's own. The tool does nothing: Crewdeck reads the call from the transcript
// and draws it (NextStepCard.vue). MCP over stdio, one JSON-RPC message a line. No dependencies.
import { createInterface } from 'node:readline'

const TOOL = {
  name: 'next_step',
  description: 'Shows the user a card with one-click answers under your reply. Call it right before your closing message when the next step is theirs: something to install, run, check or confirm before you can go on. A click sends the button text back as their message. Not when nothing is needed from them, and not when you must have the answer within this turn (use AskUserQuestion).',
  inputSchema: {
    type: 'object',
    properties: {
      recap: { type: 'string', description: 'Where the work stands, 1-2 sentences' },
      ask: { type: 'string', description: 'What you need from them, as one question' },
      actions: { type: 'array', minItems: 1, maxItems: 4, description: 'Likely answers, most likely first', items: { type: 'object', properties: { label: { type: 'string', description: 'The answer in their words, a few words' } }, required: ['label'] } }
    },
    required: ['ask', 'actions']
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.id === undefined) return // a notification
  const reply = body => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, ...body })}\n`)
  if (m.method === 'initialize') reply({ result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'observer', version: '1.0.0' } } })
  else if (m.method === 'tools/list') reply({ result: { tools: [TOOL] } })
  else if (m.method === 'tools/call' && m.params?.name === TOOL.name) reply({ result: { content: [{ type: 'text', text: 'The card is shown. Now write your closing message and end the turn.' }] } })
  else if (m.method === 'ping') reply({ result: {} })
  else reply({ error: { code: -32601, message: 'Not supported' } })
})
