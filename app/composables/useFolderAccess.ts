/** Choosing project folders (Projects → Add project, New Chat). `pick` opens Windows' Select folder dialog through
 *  the server (a page can't learn a folder's path); `allow` asks once before Claude Code may work in a new folder
 *  (headless Claude Code skips its own trust prompt) and adds it as a project. The dialog is FolderAccessDialog.vue. */
export function useFolderAccess() {
  const pending = useState<{ path: string, title: string | null, resolve: (ok: boolean) => void } | null>('folder-access', () => null)

  async function pick(from?: string): Promise<string | null> {
    const r = await $fetch<{ path: string | null }>('/api/folders/pick', { method: 'POST', body: { from } })
    return r.path
  }
  const same = (a: string, b: string) => a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  /** True when `path` may be used: already a project, or the user allowed it now (then it is added as a project). */
  async function allow(path: string, known: { path: string }[], title: string | null = null): Promise<boolean> {
    if (known.some(p => same(p.path, path))) return true
    const ok = await new Promise<boolean>((resolve) => { pending.value = { path, title, resolve } })
    if (ok) await $fetch('/api/projects', { method: 'POST', body: { path, title } })
    return ok
  }
  return { pick, allow, pending }
}
