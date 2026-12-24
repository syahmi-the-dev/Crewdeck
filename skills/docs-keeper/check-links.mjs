// Checks that every relative Markdown link in docs/ and skills/ of a project points to a file that exists.
// Usage, from the project root: node skills/docs-keeper/check-links.mjs (project copy) or node ~/.claude/skills/docs-keeper/check-links.mjs (global) [root]
// Exit 0 = all links resolve, 1 = broken links listed.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'

const root = resolve(process.argv[2] || process.cwd()) // project root: argument, or the current folder
const files = []
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (p.endsWith('.md')) files.push(p)
  }
}
for (const dir of ['docs', 'skills']) if (existsSync(join(root, dir))) walk(join(root, dir))

const broken = []
for (const file of files) {
  // Drop fenced code blocks and inline code: examples there are not links.
  const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue
    const path = decodeURIComponent(target.split('#')[0])
    if (!existsSync(resolve(dirname(file), path))) broken.push(`${file.slice(root.length + 1)} -> ${target}`)
  }
}
console.log(broken.length ? `Broken links:\n${broken.join('\n')}` : `OK: ${files.length} files, all relative links resolve`)
process.exit(broken.length ? 1 : 0)
