type Node = string | { open: '{' | '[', items: { key?: string, value: Node }[] }

/**
 * JSON laid out for reading: two spaces per level, short lists of plain values on one line. null = not a JSON object or list.
 * Works on the text itself, not on parsed values, so long numbers, escapes and repeated keys stay exactly as they were written.
 */
export function formatJson(text: string): string | null {
  const src = text.trim()
  if (!/^[{[]/.test(src) || src.length > 200_000) return null
  try {
    JSON.parse(src)
    const tokens = src.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g)!
    let i = 0
    const read = (): Node => {
      const t = tokens[i++]!
      if (t !== '{' && t !== '[') return t
      const node: Node = { open: t, items: [] }
      while (tokens[i] !== '}' && tokens[i] !== ']') {
        if (tokens[i] === ',') i++
        if (t === '{') { const key = tokens[i]!; i += 2; node.items.push({ key, value: read() }) } else node.items.push({ value: read() })
      }
      i++
      return node
    }
    const write = (n: Node, pad: string, root = false): string => {
      if (typeof n === 'string') return n
      const close = n.open === '{' ? '}' : ']'
      if (!n.items.length) return n.open + close
      if (n.items.every(x => typeof x.value === 'string') && !(root && n.open === '{' && n.items.length > 1)) {
        const line = n.items.map(x => (x.key ? `${x.key}: ` : '') + x.value).join(', ')
        if (line.length <= 60) return n.open === '{' ? `{ ${line} }` : `[${line}]`
      }
      const inner = `${pad}  `
      if (inner.length > 200) throw new Error('too deep') // each level is indented: a small file would become a huge text
      return `${n.open}\n${n.items.map(x => inner + (x.key ? `${x.key}: ` : '') + write(x.value, inner)).join(',\n')}\n${pad}${close}`
    }
    return write(read(), '', true)
  } catch { return null } // not JSON, or nested too deep
}
