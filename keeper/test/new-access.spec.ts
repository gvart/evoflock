import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('what an agent may reach is shown, checked before it happens, and changed by a policy of one\'s own', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  await expect(page.getByRole('heading', { name: 'Access', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'What Alba may reach' })).toBeVisible()
  // before anything is set up everybody has Member, from Everyone
  await expect(page.getByRole('region', { name: 'What Alba may reach' }).getByRole('link', { name: 'Member' })).toBeVisible()
  await expect(page.getByRole('row', { name: /A board it is not on yet.*Yes.*Member, from Everyone/ })).toBeVisible()

  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('Yes, it may')).toBeVisible()
  await expect(page.getByText('Rule 1 of Member, from Everyone says so.')).toBeVisible()

  // a policy that makes founding a board wait for a yes
  await page.getByRole('link', { name: 'Policies' }).click()
  await expect(page.getByRole('heading', { name: 'Ready-made' })).toBeVisible()
  await page.getByRole('link', { name: 'New policy' }).click()
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  await page.getByLabel('Name', { exact: true }).fill('Careful')
  await page.getByRole('group', { name: 'What rule 1 says' }).getByRole('button', { name: 'Ask first' }).click()
  await page.getByRole('combobox', { name: /^Add to rule 1: May it do this/ }).click()
  await page.getByRole('option', { name: 'Boards: Found a board' }).click()
  await page.getByRole('combobox', { name: /^Add to rule 1: With this/ }).click()
  await page.getByRole('option', { name: 'Every board' }).click()
  await expect(page.getByLabel('The rules as text')).toContainText('"board:found"')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Careful', level: 1 })).toBeVisible()
  await page.getByRole('combobox', { name: /^Give it to an agent or a group/ }).click()
  await page.getByRole('option', { name: 'Alba' }).click()
  await expect(page.getByRole('button', { name: 'Take away' })).toBeVisible()
  const made = (await api(page, '/access')).policies.find((p: { name: string }) => p.name === 'Careful')
  expect(made).toMatchObject({ builtin: false, rules: [{ effect: 'ask', do: ['board:found'], on: ['board:*'] }], given: { creatures: [{ id: 1 }] } })

  await open(page, '#/access')
  await expect(page.getByRole('row', { name: /A board it is not on yet.*Found a board.*Asks you first.*Careful/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /A board it is not on yet.*Join a board.*Yes.*Member/ })).toBeVisible()
  await page.getByRole('combobox', { name: /^Wants to/ }).click()
  await page.getByRole('option', { name: 'Boards: Found a board' }).click()
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('It asks you first')).toBeVisible()

  // taken away again from where it is shown
  await page.getByRole('button', { name: 'Take Careful away from Alba' }).click()
  await expect(page.getByRole('row', { name: /A board it is not on yet.*Found a board, Join a board.*Yes/ })).toBeVisible()
  expect(wrong).toEqual([])
})

test('an admin is an agent with the policy Admin: it may manage the others, and a ready-made policy stays as it is', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  await page.getByRole('button', { name: /^Moss/ }).click()
  await expect(page.getByRole('heading', { name: 'What Moss may reach' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Alba.*Anything.*No.*Nothing says it may/ })).toBeVisible()
  await page.getByRole('button', { name: 'Give a policy' }).click()
  await page.getByRole('combobox', { name: /^Policy/ }).click()
  await page.getByRole('option', { name: 'Admin' }).click()
  await page.getByRole('button', { name: 'Give it' }).click()
  await expect(page.getByRole('row', { name: /Alba.*See how they are.*Yes.*Admin/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Alba.*Read their thoughts.*Asks you first.*Admin/ })).toBeVisible()
  expect((await api(page, '/access/check', { creature: 2, act: 'agent:pause', thing: 'agent:1' })).decision).toMatchObject({ effect: 'allow', by: { name: 'Admin' } })

  await page.getByRole('region', { name: 'What Moss may reach' }).getByRole('link', { name: 'Admin' }).click()
  await expect(page.getByRole('heading', { name: 'Admin', level: 1 })).toBeVisible()
  await expect(page.getByLabel('Name', { exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Make a copy to change' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Copy of Admin')
  await api(page, '/access/give', { policy: 'admin', to: { creature: 2 }, give: false })
  expect(wrong).toEqual([])
})

test('the Access page fits every window and can be read in dark and light', async ({ page }) => {
  await enter(house, page, '#/access')
  await expect(page.getByRole('heading', { name: 'What Alba may reach' })).toBeVisible()
  await sound(page)
  await open(page, '#/access/policies/member')
  await expect(page.getByRole('heading', { name: 'Member', level: 1 })).toBeVisible()
  await sound(page)
})
