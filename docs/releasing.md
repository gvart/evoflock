# Releasing the desktop app

1. **Every commit says what kind of change it is.** Its first line begins with `feat:` (new), `fix:`, `perf:`, `revert:`,
   `docs:`, `test:`, `refactor:`, `build:`, `ci:` or `chore:`. An `!` before the colon says that something old stops working.
   Write `feat` and `fix` for the person who uses the app: these lines are the list of what is new. Pull requests are merged
   with a merge commit, so that their commits stay as they are.
2. **release-please keeps one pull request open**, "chore: release 0.2.0", with the next version and what is new. `fix` raises
   the last number, `feat` and, before 1.0, `!` the middle one. The other kinds make no release by themselves.
3. **Merging that pull request makes the release.** The [Release workflow](../.github/workflows/release.yml) packs the app on
   Windows, Mac and Linux, signs it, starts what it packed, and publishes it. Installed apps find it within a day.

A release that is not signed for Mac stays a draft that only you can see. Without the Windows keys it is published, and
Windows warns before installing it. After adding keys, run the Release
workflow by hand with its tag. To publish a draft without signatures anyway, press Publish on it.

## Once, before the first release

In the repository's settings, Actions, General, Workflow permissions: turn on **Allow GitHub Actions to create and approve
pull requests**. Then add these under Secrets and variables, Actions, as repository secrets.

### Mac

Needs a membership in the [Apple Developer Program](https://developer.apple.com/programs/).

| Secret | What it is |
|---|---|
| `APPLE_CERTIFICATE` | the "Developer ID Application" certificate with its private key, exported from Keychain Access as `.p12`, in base64: `base64 -i wren.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | the password you gave that export |
| `APPLE_API_KEY` | the whole text of the `.p8` file of a team key from App Store Connect, Users and Access, Integrations, with the role Developer |
| `APPLE_API_KEY_ID` | the ID of that key |
| `APPLE_API_ISSUER` | the Issuer ID above the list of keys |

### Windows, when you have it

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
