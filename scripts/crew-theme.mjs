// Check a Crew theme before you publish it: node scripts/crew-theme.mjs <folder>
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkCrewTheme } from '../shared/crewTheme.ts'

const folder = process.argv[2]
if (!folder) { console.error('Usage: node scripts/crew-theme.mjs <folder with theme.json>'); process.exit(2) }
const { manifest, problems, warnings } = await checkCrewTheme(async (name) => { try { return new Uint8Array(readFileSync(join(folder, name))) } catch { return null } })
for (const p of problems) console.log(`PROBLEM  ${p}`)
for (const w of warnings) console.log(`note     ${w}`)
console.log(manifest ? `"${manifest.name}" is a good Crew theme.` : 'Not a good Crew theme yet.')
process.exit(manifest ? 0 : 1)
