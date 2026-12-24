/** The gallery panel (left side, like the code panel): files Claude made, shown rendered. One of the two left panels
 *  is open at a time. */
export function useGalleryPanel() {
  const state = useState('gallery-panel', () => ({ open: false }))
  return { state, open: () => { state.value.open = true }, close: () => { state.value.open = false }, toggle: () => { state.value.open = !state.value.open } }
}
