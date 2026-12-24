/**
 * Measures grid cards via ResizeObserver and assigns CSS grid row spans so
 * cards in subsequent rows pack tightly under shorter cards above them.
 */
export function useMasonryGrid(gapY: number, rowPx = 8, fallbackHeight = 240) {
  const heights = ref<Record<string, number>>({})
  const masonry = ref(false)
  const cardEls = new Map<string, HTMLElement>()
  let ro: ResizeObserver | null = null

  function syncHeight(id: string, el: HTMLElement) {
    const h = Math.ceil(el.offsetHeight)
    if (h > 0 && heights.value[id] !== h) heights.value[id] = h
  }

  function setCardRef(id: string, el: unknown) {
    const prev = cardEls.get(id)
    const next = el instanceof HTMLElement ? el : null
    if (prev === next) return
    if (prev) ro?.unobserve(prev)
    if (next) {
      cardEls.set(id, next)
      ro?.observe(next)
      if (masonry.value) queueMicrotask(() => syncHeight(id, next))
    } else {
      cardEls.delete(id)
      delete heights.value[id]
    }
  }

  function cardStyle(id: string) {
    if (!masonry.value) return undefined
    const h = heights.value[id]
    return { gridRowEnd: `span ${Math.ceil(((h ?? fallbackHeight) + gapY) / rowPx)}` }
  }

  onMounted(() => {
    ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement
        const id = el.dataset.sessionId
        if (id) syncHeight(id, el)
      }
    })
    for (const [id, el] of cardEls) {
      syncHeight(id, el)
      ro.observe(el)
    }
    masonry.value = true
  })

  onBeforeUnmount(() => {
    ro?.disconnect()
    ro = null
    cardEls.clear()
  })

  return { masonry, setCardRef, cardStyle }
}
