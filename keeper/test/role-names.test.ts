import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { HOME_ROLE, keepHome } from '../src/home.ts'
import { keepRoleNames, roleNameOf } from '../src/role-names.ts'

test('one without a name goes by its role; the one that looks after the home is the housekeeper, and a later life is nobody of these', () => {
  const house = mkdtempSync(join(tmpdir(), 'names-'))
  assert.equal(roleNameOf(house, 1, 1), null)
  keepHome(house, { creature: 1, life: 4 })
  assert.deepEqual([roleNameOf(house, 1, 4), roleNameOf(house, 1, 5), roleNameOf(house, 2, 4)], ['Housekeeper', null, null])
  keepRoleNames(house, [{ creature: 1, life: 4, name: HOME_ROLE.name }, { creature: 2, life: 1, name: 'Night watch' }])
  assert.deepEqual([roleNameOf(house, 1, 4), roleNameOf(house, 2, 1), roleNameOf(house, 2, 2), roleNameOf(house, 2, null)], ['Housekeeper', 'Night watch', null, null])
  keepRoleNames(house, [{ creature: 1, life: 4, name: 'Gardener' }])
  assert.deepEqual([roleNameOf(house, 1, 4), roleNameOf(house, 2, 1)], ['Gardener', null])
})
