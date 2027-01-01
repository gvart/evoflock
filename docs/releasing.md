# Releasing the desktop app

1. **Pull requests are squashed and merged, never merged another way,** so that `main` has one commit for each. That commit is
   named like the pull request, with its number: `feat: agents can sing (#163)`.
   **The title says what kind of change it is.** It begins with `feat:` (new), `fix:`, `perf:`, `revert:`, `docs:`, `test:`,
   `refactor:`, `build:`, `ci:` or `chore:`. An `!` before the colon says that something old stops working. Write `feat` and `fix`
   for the person who uses the app: these titles are the list of what is new. Who merges through GitHub's API gives the title
   along (`commit_title`) and leaves the message empty, or a pull request with one commit takes the name of that commit and
   is missing from the list.
2. **release-please keeps one pull request open**, "chore: release 0.2.0", with the next version and what is new. `fix` raises
   the last number, `feat` and, before 1.0, `!` the middle one. The other kinds make no release by themselves.
3. **Merging that pull request makes the release.** The [Release workflow](../.github/workflows/release.yml) packs the app on
   Windows, Mac and Linux, signs it where it has the keys, starts what it packed, and publishes it. Installed apps find it within a day.
   **To wait less,** pack before the merge, for example while the last tests run: start the Release workflow by hand with `ahead`, on
   a branch that has what `main` will have after the merge (that pull request squashed onto `main`). The merge then publishes those files, if nothing in the code has changed since. Otherwise it
   packs as usual.

**What is new is told to the agents, too.** After an update each agent hears once, in its next wakes, of what it can use now: the list is
`NEWS` in [`engine/src/whats-new.ts`](../engine/src/whats-new.ts). Whoever builds something that agents can use adds one or two sentences there, at the end: what it is and when to
use it, who can, which tools came with it, and the number of the pull request. `engine/test/whats-new.test.ts` keeps anything from being forgotten:

- It fails at once when there is a new tool, input or choice that is neither named in `NEWS` nor in `engine/test/fixtures/known-tools.txt`.
- It fails on the release's pull request when a line under "New" in the changelog is neither in `NEWS` nor in the test's `NOT_TOLD`. So run it there
  before merging, and put what is missing into `main` with a pull request of its own.

**Without keys** the release is published all the same, and its notes say how to open the app. A Mac stops the first start until
Open Anyway is pressed in System Settings, Privacy & Security, and the app there only tells about a new version, with a link.
Windows warns before installing; there and on Linux the app updates itself.

If packing failed, the release stays a draft: run the Release workflow by hand with its tag.

## Once, before the first release

In the repository's settings:

- Actions, General, Workflow permissions: turn on **Allow GitHub Actions to create and approve pull requests**.
- General, Pull Requests: only **Allow squash merging**, with **Pull request title** as its default message.

## What a release has

| File | Who needs it |
|---|---|
| `.dmg`, `.exe`, `.AppImage`, `.deb`, each for two kinds of processor | people |
| `latest.yml`, `latest-linux.yml`, `latest-linux-arm64.yml` | installed apps: what is new, and its checksum. evoflock.com also reads them for its download page |
| `latest-mac.yml` | evoflock.com, and an app on a Mac once it is signed |
| `.exe.blockmap` | installed apps on Windows, so that an update gets only what changed |
| `install.sh` | [evoflock.com/install.sh](self-hosting.md) leads to it |
| `.zip` and `.zip.blockmap` for the Mac | only in a signed release: the app updates itself from them |

GitHub adds the source code twice by itself. The house as a container image is a
[package](https://github.com/gvart/evoflock/pkgs/container/evoflock) beside it, `ghcr.io/gvart/evoflock`, made by the
[Image workflow](../.github/workflows/image.yml) once the release is out. If only that failed, run it by hand with the release's tag.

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

GitHub shows the SHA-256 checksum of each file next to it on the release's page. To check a download, compare it with what
`sha256sum <file>` prints (on a Mac `shasum -a 256 <file>`).
