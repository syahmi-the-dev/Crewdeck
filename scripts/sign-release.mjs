#!/usr/bin/env node
// Signs release archives (ADR 0041): writes <file>.sig, the base64 Ed25519 signature of the whole file, made with the
// private key (PEM, PKCS#8) in CREWDECK_RELEASE_KEY. The release workflow runs it; the key is the repository's secret and
// is never written to disk. Crewdeck checks the signature against the public keys in scripts/release.mjs.
//   CREWDECK_RELEASE_KEY="$(cat key.pem)" node scripts/sign-release.mjs dist/crewdeck-*.tar.gz
import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { releaseKeys, signedByUs } from './release.mjs'

const pem = process.env.CREWDECK_RELEASE_KEY
if (!pem?.trim()) { console.error('[sign] CREWDECK_RELEASE_KEY is empty: nothing signed.'); process.exit(1) }
const key = createPrivateKey(pem)
if (key.asymmetricKeyType !== 'ed25519') { console.error('[sign] CREWDECK_RELEASE_KEY is not an Ed25519 key.'); process.exit(1) }
const pub = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
// Once Crewdeck knows its keys, a release signed with any other would be refused by every copy: stop here instead.
if (releaseKeys().length && !releaseKeys().includes(pub)) { console.error(`[sign] This key (${pub}) is not one of the keys in scripts/release.mjs, so Crewdeck would refuse what it signs.`); process.exit(1) }
const files = process.argv.slice(2)
if (!files.length) { console.error('[sign] Name the files to sign.'); process.exit(1) }
for (const f of files) {
  const bytes = readFileSync(f)
  const sig = sign(null, bytes, key).toString('base64')
  if (!signedByUs(bytes, sig, [pub])) { console.error(`[sign] ${f}: the signature does not check out.`); process.exit(1) }
  writeFileSync(`${f}.sig`, `${sig}\n`)
  console.log(`[sign] ${basename(f)}.sig`)
}
console.log(`[sign] Public key: ${pub}`)
