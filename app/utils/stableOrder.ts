/**
 * Orders items for a live list without moving the ones the user is watching.
 * Active items that were already shown keep their previous index; every other item
 * (quiet ones and newcomers) fills the free slots in `sorted` order.
 */
export function stableOrder<T>(sorted: T[], key: (t: T) => string, active: (t: T) => boolean, prev: string[]): T[] {
  const out: (T | undefined)[] = new Array(sorted.length)
  const rest: T[] = []
  for (const t of sorted) {
    const i = prev.indexOf(key(t))
    if (i >= 0 && i < out.length && !out[i] && active(t)) out[i] = t
    else rest.push(t)
  }
  let j = 0
  for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = rest[j++]
  return out as T[]
}
