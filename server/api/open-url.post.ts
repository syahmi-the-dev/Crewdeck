// Open a web link in the default browser. The dashboard's own window (scripts/desk.mjs) runs on a separate Edge
// profile, so a link opened there is signed in nowhere (Atlassian, GitHub, …); Windows' URL handler uses the owner's
// default browser and profile instead. Only http(s): any other scheme could start a program.
import { spawn } from 'node:child_process'

export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const raw = String((await readBody<{ url?: unknown }>(event))?.url ?? '')
  let url: URL
  try { url = new URL(raw) } catch { throw createError({ statusCode: 400, statusMessage: 'Not a URL' }) }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.href.length > 8000) throw createError({ statusCode: 400, statusMessage: 'Only http and https links' })
  if (isMac) { await macOpen([url.href]); return { ok: true } }
  // url.href is percent-encoded (no spaces or quotes); a comma is encoded too, because explorer.exe splits its argument there.
  await new Promise<void>((resolve, reject) => {
    const child = spawn('explorer.exe', [url.href.replaceAll(',', '%2C')], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
  return { ok: true }
})
