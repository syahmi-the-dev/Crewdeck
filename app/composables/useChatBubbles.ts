/** Settings → General → Chat look (this browser only). On: like Claude Desktop, your messages in bubbles on the right,
 *  Claude's text plain, tool calls in words. Off: Claude Code's terminal look. */
export function useChatBubbles() {
  const on = useState('chat-bubbles', () => (import.meta.client ? localStorage.getItem('observer:bubbles') !== 'off' : true))
  watch(on, v => localStorage.setItem('observer:bubbles', v ? 'on' : 'off'))
  return on
}

/** Settings → General → Tips (this browser only): commands to discover, above the message box (utils/chatTips.ts). */
export function useChatTips() {
  const on = useState('chat-tips', () => (import.meta.client ? localStorage.getItem('observer:tips') !== 'off' : true))
  watch(on, v => localStorage.setItem('observer:tips', v ? 'on' : 'off'))
  return on
}

export type ThinkingMode = 'all' | 'reply' | 'none'
/** Settings → General → Claude's thinking (this browser only; display only, it costs no tokens either way):
 *  `all` every thought; `reply` only thinking that leads straight into a reply to you (thinking between tool calls,
 *  while Claude works on its own, is hidden); `none` no thinking. */
export function useThinkingMode() {
  const mode = useState<ThinkingMode>('thinking-mode', () => {
    const v = import.meta.client ? localStorage.getItem('observer:thinking') : null
    return v === 'reply' || v === 'none' ? v : 'all'
  })
  watch(mode, v => localStorage.setItem('observer:thinking', v))
  return mode
}
