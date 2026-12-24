const KEY = 'observer:colors'
const read = () => { try { return cleanColors(JSON.parse(localStorage.getItem(KEY) ?? '{}')) } catch { return cleanColors({}) } }

function draw(c: Colors) {
  let el = document.getElementById('obs-colors')
  if (!el) { el = document.createElement('style'); el.id = 'obs-colors'; document.head.append(el) }
  el.textContent = colorsCss(c)
}

/** Settings → Colours (this browser only, applied at once; app/utils/colors.ts). */
export function useColors() {
  const colors = useState<Colors>('colors', read)
  function set(next: Colors) {
    colors.value = cleanColors(next)
    draw(colors.value)
    if (anyColor(colors.value)) localStorage.setItem(KEY, JSON.stringify(colors.value))
    else localStorage.removeItem(KEY)
  }
  /** At the start, and when another window of the dashboard changed them. */
  function load() { colors.value = read(); draw(colors.value) }
  return { colors, set, load }
}
