import { ACCOUNTS_DIR, lockAccounts, unlockAccounts } from './central-accounts.ts'

// Run by hand, as root, while the helper is stopped: `unlock` writes the list of accounts as plain text again, for going
// back to a version that does not know the encrypted one. `lock` is what the helper does by itself at its start.
const what = process.argv[2]
const dir = process.env.ACCOUNTS_DIR ?? ACCOUNTS_DIR
if (what !== 'lock' && what !== 'unlock') {
  console.error('usage: main-accounts.ts lock|unlock')
  process.exit(2)
}
try {
  const n = what === 'lock' ? lockAccounts(dir) : unlockAccounts(dir)
  console.log(n === null ? `nothing to do: there is no ${what === 'lock' ? 'plain' : 'encrypted'} list` : `${n} account${n === 1 ? '' : 's'} ${what === 'lock' ? 'encrypted' : 'written as plain text'}`)
} catch (err) {
  console.error((err as Error).message)
  process.exit(1)
}
