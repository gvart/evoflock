// Settings → Accounts, over the real steward: only what a creature on another computer is, is stood in for.
import { test, expect as plainly, type Page } from '@playwright/test'
import { chmodSync } from 'node:fs'
import { accountsWorld, SECRET } from './fixtures/accounts-world.ts'
import { PASSWORD } from './fixtures/seed.ts'

// each click reads and writes files through processes of their own, which takes a while on a busy computer
const expect = plainly.configure({ timeout: 30_000 })

const errorsOf = (page: Page) => {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)|40[09] \(|50[02] \(/.test(m.text()) && !/\/api\/(unread|boards)$|\/api\/c\/h1:1\//.test(m.location().url)) list.push(`${m.text()} ${m.location().url}`) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, base: string, hash: string) {
  await page.goto(`${base}/#/${hash}`)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
const button = (page: Page, name: string) => page.locator('#sp-shared').getByRole('button', { name, exact: true })
const label = (page: Page, name: string) => page.locator('#sa-new').getByLabel(name, { exact: true })
const box = (page: Page, who: string, what: string) => page.getByRole('checkbox', { name: `${who} may use ${what}`, exact: true })

for (const [size, viewport] of [['1440', { width: 1440, height: 900 }], ['375', { width: 375, height: 812 }]] as const) {
  test.describe(size, () => {
    test.use({ viewport })

    test('an account is set up once, given to one creature and taken back, changed and removed; its secret is on no page', async ({ page }) => {
      test.setTimeout(180_000)
      const w = accountsWorld(), { x, two } = await w.web()
      const errors = errorsOf(page)
      w.write(2, [{ service: 'Forum', username: 'moss', secret: 'SENTINEL-own', by: 'self' }])
      try {
        await page.route('**/api/creatures', async (r) => {
          const d = await (await r.fetch()).json()
          await r.fulfill({ json: { ...d, creatures: [...d.creatures, { id: 'h1:1', host: 'h1', name: 'Fern', runtime: 'bare', alive: true }], hosts: [{ id: 'h1', name: 'attic', status: 'online' }] } })
        })
        // by the way a person takes there
        await open(page, x.base, 'settings/limits')
        await (size === '375' ? page.locator('.st-link', { hasText: 'Accounts for all creatures' }) : page.getByRole('tab', { name: 'Accounts', exact: true })).click()
        await expect(page.locator('#sa-empty')).toBeVisible()
        await expect(page.locator('#sa-own li')).toHaveText(['Moss: Forum moss'])
        await fits(page)

        await button(page, 'Add an account').click()
        await expect(page.locator('#sa-new select').locator('option')).toHaveText(['Mail', 'Reddit', 'YouTube', 'Instagram', 'Mastodon', 'GitHub', 'Other'])
        await expect(page.locator('#sa-help')).toContainText('app password')
        await expect(page.locator('#sa-help')).toContainText(/IMAP .* SMTP/)
        await page.locator('#sa-new select').selectOption('Reddit')
        await expect(label(page, 'Service')).toHaveValue('Reddit')
        await page.locator('#sa-new select').selectOption('Other')
        await expect(label(page, 'Service')).toHaveValue('')
        for (const k of ['Mail', 'Reddit', 'YouTube', 'Instagram', 'Mastodon', 'GitHub', 'Other']) { await page.locator('#sa-new select').selectOption(k); await expect(page.locator('#sa-help')).toContainText('made for creatures') }
        await page.locator('#sa-new select').selectOption('Mail')
        await button(page, 'Save').click()
        await expect(page.locator('#sa-new [role="alert"]')).toContainText('needs')
        await label(page, 'Username').fill('robin@example.org')
        await label(page, 'Secret').fill(SECRET)
        await expect(label(page, 'Secret')).toHaveAttribute('type', 'password')
        await label(page, 'Note').fill('<b>IMAP</b> imap.example.org')
        await fits(page)
        await button(page, 'Save').click()

        // nobody has it by itself
        const mail = 'Mail robin@example.org'
        await expect(page.locator('#sa-msg')).toContainText('given to nobody yet')
        await expect(page.locator('#sa-list b')).toHaveText(['Mail']) // the note is text
        for (const who of ['Wren', 'Moss']) await expect(box(page, who, mail)).not.toBeChecked()
        await expect(page.locator('#sa-list')).toContainText('can post in public with it, without asking you')
        await expect(page.getByRole('checkbox', { name: 'Fern on attic: not from here yet' })).toBeDisabled()

        await box(page, 'Moss', mail).click()
        await expect(page.locator('#sa-msg')).toContainText('Moss has Mail robin@example.org from its next wake')
        await expect(box(page, 'Moss', mail)).toBeChecked()
        await expect(box(page, 'Moss', mail)).toBeFocused()
        await expect(box(page, 'Wren', mail)).not.toBeChecked()
        expect(w.read(2)[1]).toEqual({ service: 'Mail', username: 'robin@example.org', secret: SECRET, note: '<b>IMAP</b> imap.example.org', by: 'maker' })
        await fits(page)

        // an empty secret keeps the old one
        await button(page, `Edit ${mail}`).click()
        await expect(label(page, 'Secret')).toHaveValue('')
        await label(page, 'Username').fill('new@example.org')
        await button(page, 'Save').click()
        const now = 'Mail new@example.org'
        await expect(page.locator('#sa-msg')).toHaveText('Saved. Moss has it as it is now.')
        expect([w.read(2)[1].username, w.read(2)[1].secret]).toEqual(['new@example.org', SECRET])

        // "Its accounts" of Moss says where this one is changed, and can still remove its own
        await page.evaluate(() => { location.hash = '#/c/2/settings/accounts' })
        const rows = page.locator('#acc-rows tr')
        await expect(rows).toHaveCount(2)
        await expect(rows.nth(0).getByRole('button', { name: /^Remove/ })).toBeVisible()
        await expect(rows.nth(1).getByRole('button')).toHaveCount(0)
        await fits(page)
        await rows.nth(1).getByRole('link', { name: 'Change in Accounts' }).click()

        await box(page, 'Moss', now).click()
        await expect(page.locator('#sa-msg')).toContainText('does not forget a password')
        await expect(box(page, 'Moss', now)).not.toBeChecked()
        expect(w.read(2)).toHaveLength(1)

        // one that cannot be written keeps it, and is named
        await box(page, 'Moss', now).click()
        await expect(box(page, 'Moss', now)).toBeChecked()
        chmodSync(w.homes.get(2)!, 0o500)
        await button(page, `Remove ${now}`).click()
        await expect(page.locator('#sa-new')).toContainText('It is taken from Moss first')
        await button(page, 'Remove it').click()
        await expect(page.locator('#sa-new [role="alert"]')).toContainText('This is about Moss.')
        chmodSync(w.homes.get(2)!, 0o700)
        expect(await page.evaluate(() => document.documentElement.outerHTML + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('SENTINEL')
        await button(page, 'Remove it').click()
        await expect(page.locator('#sa-empty')).toBeVisible()

        // a file that is no list
        await button(page, 'Add an account').click()
        await label(page, 'Username').fill('robin@example.org')
        await label(page, 'Secret').fill(SECRET)
        w.write(2, 'SENTINEL')
        await button(page, 'Save').click()
        await expect(box(page, 'Moss', mail)).toBeDisabled()
        await expect(page.locator('#sa-list')).toContainText('Moss: its list of accounts can’t be read')
        // given to nobody, so its file is no matter here
        await button(page, `Remove ${mail}`).click()
        await expect(page.locator('#sa-new')).toContainText('It is given to nobody')
        await expect(page.locator('#sa-new')).not.toContainText('Moss')
        await button(page, 'Keep it').click()
        await fits(page)
        expect(errors).toEqual([])
      } finally { chmodSync(w.homes.get(2)!, 0o700); await x.close(); two.close() }
    })

    test('an entry the creature wrote itself is no tick, a file that cannot be read is named, and long names fit', async ({ page }) => {
      test.setTimeout(180_000)
      const w = accountsWorld(), { x, two } = await w.web()
      try {
        const long = 'w'.repeat(120), name = `Mail ${long}`
        const id = await w.add({ service: 'Mail', username: long, secret: SECRET })
        w.write(2, [{ service: 'Mail', username: long, secret: 'x', by: 'maker' }, { service: 'Forum', username: '\u202eedam', secret: 'x', by: 'self' }])
        await open(page, x.base, 'settings/shared')
        await expect(box(page, 'Moss', name)).not.toBeChecked()
        await expect(page.locator('#sa-list')).toContainText('Moss: has an entry of this name that you did not give')
        await expect(page.locator('#sa-own li').first().locator('b')).toHaveText('Moss')
        await expect(page.locator('#sa-own bdi')).toHaveText('\u202eedam')
        await fits(page)
        await button(page, `Remove ${name}`).click()
        await expect(page.locator('#sa-new')).toContainText('Moss has an entry of this name that you did not give. It stays.')
        await fits(page)
        await button(page, 'Keep it').click()

        // while one box is saved nothing else can be begun
        let go = () => {}
        const held = new Promise<void>((r) => { go = r })
        await page.route('**/creatures/2', async (r) => { await held; await r.continue() })
        await box(page, 'Moss', name).click()
        for (const b of ['Add an account', `Edit ${name}`, `Remove ${name}`]) await expect(button(page, b)).toBeDisabled()
        go()
        await expect(box(page, 'Moss', name)).toBeChecked()
        for (const b of ['Add an account', `Edit ${name}`, `Remove ${name}`]) await expect(button(page, b)).toBeEnabled()
        expect(w.read(2)[0].secret).toBe(SECRET)

        // only what was changed is sent, and what was typed is gone with the page
        await button(page, `Edit ${name}`).click()
        await fits(page)
        await label(page, 'Secret').fill('SENTINEL-typed')
        await page.evaluate(() => { location.hash = '#/now' })
        await expect(page.locator('#sa-new input')).toHaveCount(0)
        await page.evaluate(() => { location.hash = '#/settings/shared' })
        await button(page, `Edit ${name}`).click()
        await label(page, 'Username').fill(long.slice(1))
        await label(page, 'Username').fill(long)
        await label(page, 'Secret').fill(SECRET)
        const sent = page.waitForRequest((r) => r.method() === 'PATCH')
        await button(page, 'Save').click()
        expect((await sent).postDataJSON()).toEqual({ secret: SECRET })
        await expect(page.locator('#sa-msg')).toHaveText('Saved. Moss has it as it is now.')

        w.write(2, 'no list')
        await page.reload()
        await expect(box(page, 'Moss', name)).toBeChecked()
        await button(page, `Remove ${name}`).click()
        await expect(page.locator('#sa-new')).toContainText('The accounts of Moss can’t be read now')
        await button(page, 'Remove it').click()
        await expect(page.locator('#sa-new [role="alert"]')).toContainText('This is about Moss.')
        expect(w.saved().map((a: { id: string }) => a.id)).toEqual([id])
        await fits(page)
      } finally { await x.close(); two.close() }
    })
  })
}
