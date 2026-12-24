/** Files dragged onto an element: `v-on="drop.on"` there, `drop.over` while they hover it. `enabled` false: not taken, and the browser doesn't open them. */
export function useFileDrop(add: (files: FileList) => void, enabled: () => boolean = () => true) {
  const over = ref(false)
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  const on = {
    dragover(e: DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      over.value = enabled()
      e.dataTransfer!.dropEffect = over.value ? 'copy' : 'none'
    },
    dragleave(e: DragEvent) {
      if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) over.value = false
    },
    drop(e: DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      over.value = false
      if (enabled()) add(e.dataTransfer!.files)
    }
  }
  return reactive({ over, on })
}
