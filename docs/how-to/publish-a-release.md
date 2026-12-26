# How to publish a release

Use this to put a new version of Crewdeck on GitHub as release bundles, which installed copies find and install
([ADR 0041](../explanation/decisions/0041-release-bundles-with-their-own-node.md),
[ADR 0042](../explanation/decisions/0042-updates-install-by-themselves-when-asked-signed.md)). You need Write access to
the repository to push a tag; the one-time key setup needs Admin (only the owner).

## Once: the release key (owner)

1. On your own computer, outside the repository, make the key pair:

   ```bash
   mkdir -p ~/.crewdeck-release-key && cd ~/.crewdeck-release-key && node -e "
   const c = require('crypto'), fs = require('fs')
   const { privateKey, publicKey } = c.generateKeyPairSync('ed25519')
   fs.writeFileSync('crewdeck-release.key', privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
   console.log('Public key:', publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
   "
   ```

2. Give the private key to the release workflow, and keep a copy somewhere safe (a password manager):

   ```bash
   gh secret set CREWDECK_RELEASE_KEY --repo <owner>/<repo> < ~/.crewdeck-release-key/crewdeck-release.key
   ```

3. Put the printed public key in `RELEASE_KEYS` in [scripts/release.mjs](../../scripts/release.mjs) and commit it. From
   the release that carries it on, copies refuse unsigned releases.

Never commit or paste the private key. To replace it, add the new public key to the list in a release signed with the old
key; drop the old one in a later release.

## Every release

1. Raise `version` in `package.json` (x.y.z) and add the changes to `CHANGELOG.md`; merge to `main`.
2. Tag that commit with the same version and push the tag:

   ```bash
   git tag v1.2.3 && git push origin v1.2.3
   ```

3. [.github/workflows/release.yml](../../.github/workflows/release.yml) runs: it checks that the tag matches
   `package.json`, makes a draft release, builds a bundle on Windows x64, macOS arm64 and macOS x64 (the Windows job runs
   the tests first), signs each archive, uploads it with its `.sha256` and `.sig`, and publishes the release when all
   three are on it.

## Check it worked

- The release on GitHub has, for each system, `crewdeck-<version>-<os>-<arch>.zip` or `.tar.gz`, `.sha256` and `.sig`.
- In an installed copy of the previous version: Settings → General → Updates → **Check now** lists the new version.

If the Sign step fails with "the CREWDECK_RELEASE_KEY secret is missing", the code has a key but the secret was not set
(or was set in another repository). Without a key in the code the release goes out unsigned, with a warning.
