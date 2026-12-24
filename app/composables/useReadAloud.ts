// Read a reply aloud with a voice installed on this computer. Online voices (Edge's "Natural" ones) are left out:
// they send the text to a server. One reply at a time; `speaking` is its key.
export function useReadAloud() {
  const speaking = useState<string | null>('read-aloud', () => null)
  function stop() {
    speaking.value = null
    window.speechSynthesis?.cancel()
  }
  /** The browser fills its voice list a moment after the first question. */
  async function localVoices() {
    const list = () => window.speechSynthesis?.getVoices().filter(v => v.localService) ?? []
    if (!list().length) await new Promise((r) => { window.speechSynthesis?.addEventListener('voiceschanged', r, { once: true }); setTimeout(r, 1500) })
    return list()
  }
  /** False: this browser has no voice of its own. */
  async function toggle(key: string, markdown: string): Promise<boolean> {
    if (speaking.value === key) { stop(); return true }
    const lang = navigator.language.slice(0, 2)
    const voices = await localVoices()
    const voice = voices.find(v => v.default && v.lang.startsWith(lang)) ?? voices.find(v => v.lang.startsWith(lang)) ?? voices[0]
    if (!voice) return false
    stop()
    const u = new SpeechSynthesisUtterance(plainText(markdown))
    u.voice = voice
    u.lang = voice.lang
    u.onend = u.onerror = () => { if (speaking.value === key) speaking.value = null }
    speaking.value = key
    window.speechSynthesis.speak(u)
    return true
  }
  return { speaking, toggle, stop }
}
