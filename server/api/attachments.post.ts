// Takes one file for a dashboard reply (raw body, name in x-file-name). It is written under the hook folder so
// Claude Code on the host can open it; retention removes it later. The reply then names it by `ref`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { Attachment } from '#shared/types'
import { attachmentKind } from '#shared/types'

const MAX = 25 * 1024 * 1024

export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  let name = ''
  try {
    name = decodeURIComponent(String(getHeader(event, 'x-file-name') ?? ''))
  } catch {}
  name = name.split(/[\\/]/).pop()!.replace(/[^\w.\- ()]+/g, '_').replace(/^[.\s]+/, '').slice(-120) || 'file'
  if (Number(getHeader(event, 'content-length') ?? 0) > MAX) throw createError({ statusCode: 413, statusMessage: 'Files can be up to 25 MB' })
  const body = await readRawBody(event, false)
  if (!body?.length) throw createError({ statusCode: 400, statusMessage: 'The file is empty' })
  if (body.length > MAX) throw createError({ statusCode: 413, statusMessage: 'Files can be up to 25 MB' })
  const folder = randomBytes(8).toString('hex')
  mkdirSync(join(repliesDir(), folder), { recursive: true })
  writeFileSync(join(repliesDir(), folder, name), body)
  return { ref: `replies/${folder}/${name}`, name, kind: attachmentKind(name) } satisfies Attachment
})
