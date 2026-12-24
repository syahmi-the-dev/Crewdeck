import type { Attachment } from '#shared/types'

const MAX_FILE = 25 * 1024 * 1024

/** Files picked or pasted, added to those already there: up to 10 of 25 MB each (the server's limits), and what to say when some were left out. */
export function mergeFiles(current: File[], list: ArrayLike<File>): { files: File[], error: string | null } {
  const all = [...current, ...Array.from(list)]
  return {
    files: all.filter(f => f.size <= MAX_FILE).slice(0, 10),
    error: all.some(f => f.size > MAX_FILE) ? tr('Files can be up to 25 MB') : all.length > 10 ? tr('Up to 10 files per message') : null
  }
}

/** Uploads the files one by one; the refs go with the message. */
export async function uploadFiles(files: File[]): Promise<string[]> {
  const refs: string[] = []
  for (const f of files) {
    const a = await $fetch<Attachment>('/api/attachments', { method: 'POST', body: f, headers: { 'x-file-name': encodeURIComponent(f.name), 'content-type': f.type || 'application/octet-stream' } })
    refs.push(a.ref)
  }
  return refs
}
