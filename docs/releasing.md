# Releasing the desktop app

1. **The title of every pull request says what kind of change it is.** It begins with `feat:` (new), `fix:`, `perf:`,
   `revert:`, `docs:`, `test:`, `refactor:`, `build:`, `ci:` or `chore:`. An `!` before the colon says that something old stops
   working. Write `feat` and `fix` for the person who uses the app: these titles are the list of what is new. A commit that
   begins like this gets a line of its own there, so leave it out of the commits, or the same thing is listed twice.
2. **release-please keeps one pull request open**, "chore: release 0.2.0", with the next version and what is new. `fix` raises
   the last number, `feat` and, before 1.0, `!` the middle one. The other kinds make no release by themselves.
3. **Merging that pull request makes the release.** The [Release workflow](../.github/workflows/release.yml) packs the app on
   Windows, Mac and Linux, signs it where it has the keys, starts what it packed, and publishes it. Installed apps find it within a day.

**Without keys** the release is published all the same, and its notes say how to open the app. A Mac stops the first start until
Open Anyway is pressed in System Settings, Privacy & Security, and the app there only tells about a new version, with a link.
Windows warns before installing; there and on Linux the app updates itself.

If packing failed, the release stays a draft: run the Release workflow by hand with its tag.

## Once, before the first release

In the repository's settings, Actions, General, Workflow permissions: turn on **Allow GitHub Actions to create and approve
pull requests**.

## Signing, when you want it

Add these under Secrets and variables, Actions, as repository secrets. From the next release on they are used. Whoever has an
unsigned Mac app downloads the first signed one by hand; after that it updates itself.

### Mac

Needs a membership in the [Apple Developer Program](https://developer.apple.com/programs/).

| Secret | What it is |
|---|---|
| `APPLE_CERTIFICATE` | the "Developer ID Application" certificate with its private key, exported from Keychain Access as `.p12`, in base64: `base64 -i evoflock.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | the password you gave that export |
| `APPLE_API_KEY` | the whole text of the `.p8` file of a team key from App Store Connect, Users and Access, Integrations, with the role Developer |
| `APPLE_API_KEY_ID` | the ID of that key |
| `APPLE_API_ISSUER` | the Issuer ID above the list of keys |

### Windows

Uses [Azure Artifact Signing](https://learn.microsoft.com/azure/artifact-signing/), because the keys of ordinary certificates
have to stay on a USB stick or the like. Microsoft gives it to organizations in the USA, Canada, the EU and the UK, and to
single persons only in the USA and Canada
([its list](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options), read in December 2026).

| Secret | What it is |
|---|---|
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | an app registration that has the role to sign with the certificate profile |
| `AZURE_SIGN_ENDPOINT` | the address of your region, such as `https://weu.codesigning.azure.net` |
| `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE` | the names of the signing account and of its certificate profile |
| `AZURE_SIGN_PUBLISHER` | the name in the certificate (its CN), exactly |

Keep the same publisher from then on: an installed app takes only updates signed with that name, on a Mac with the same team.
Linux has no such signature; there the app checks the file's checksum from the release.

Every release from 0.4.0 on has a file `SHA256SUMS.txt` with the checksum of each download. To check one, put both into the same folder and run
`sha256sum --ignore-missing -c SHA256SUMS.txt` (on a Mac `shasum -a 256 --ignore-missing -c SHA256SUMS.txt`).
