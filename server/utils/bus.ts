// In-process publish/subscribe used to push live updates to every open browser tab.
type Message = { type: string, payload: unknown }
type Listener = (msg: Message) => void

const listeners = new Set<Listener>()

export function publish(type: string, payload: unknown) {
  for (const l of listeners) {
    try {
      l({ type, payload })
    } catch {}
  }
}

export function subscribe(listener: Listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function listenerCount() {
  return listeners.size
}
