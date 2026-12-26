// How a release is packed: as in package.json, and signed wherever the keys for it are in the environment
// (docs/releasing.md says which). With keys, a file that can't be signed fails the build.
import { readFileSync } from 'node:fs'

const { build } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'))
const env = process.env

if (env.CSC_LINK && process.platform === 'darwin') {
  const { identity: _adHoc, ...mac } = build.mac
  // Apple looks through the app and vouches for it only with the hardened runtime
  // the .zip is what a signed app updates itself from; nobody else needs it
  const target = [...mac.target, { target: 'zip', arch: ['arm64', 'x64'] }]
  build.mac = { ...mac, target, hardenedRuntime: true, notarize: true, forceCodeSigning: true }
  build.extraMetadata = { signedForMac: true } // the app then updates itself there (src/updates.ts)
}
if (env.AZURE_CLIENT_ID && process.platform === 'win32') {
  build.win = {
    ...build.win,
    forceCodeSigning: true,
    azureSignOptions: {
      publisherName: env.AZURE_SIGN_PUBLISHER,
      endpoint: env.AZURE_SIGN_ENDPOINT,
      codeSigningAccountName: env.AZURE_SIGN_ACCOUNT,
      certificateProfileName: env.AZURE_SIGN_PROFILE,
    },
  }
}

export default build
