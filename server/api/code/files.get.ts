// Quick open (Ctrl+P in the code panel): every file under a folder, relative to it (projectFiles() in code.ts).
import { statSync } from 'node:fs'

export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const root = codePath(getQuery(event).root)
  try { if (!statSync(root).isDirectory()) throw new Error('') } catch { throw createError({ statusCode: 404, statusMessage: 'Folder not found' }) }
  return projectFiles(root)
})
