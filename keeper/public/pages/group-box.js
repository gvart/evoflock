// The box in which a group of agents is made, changed or removed.
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { living, nameOf } from '../lib/house.js'
import { inTurn, onto } from '../lib/in-turn.js'
import { dialog, did } from '../lib/ui.js'
import { html } from '../lib/view.js'

/** Says who is in a group, or its name: `to` in place of `seen`. Who came or went in another window meanwhile stays so. */
export const saveGroup = (id, seen, to, name) => inTurn(async () => {
  const now = (await get('/roles')).groups.find((g) => g.id === id)?.members.map((m) => m.id) ?? seen
  return patch(`/groups/${id}`, { ...(name === undefined ? {} : { name }), members: onto(now, seen, to) })
})
/** Makes a group, or changes or removes one: {id, name, members: [{id}]}. `first`: who is ticked in a new one. True when it was saved. */
export async function groupBox(cx, g, first = []) {
  const on = new Set((g?.members ?? first).map((m) => String(m.id))), here = living().filter((c) => !c.host)
  let name = g?.name ?? ''
  const v = await dialog({ label: g ? `The group ${g.name}` : 'New group', view: (close, again) => html`<h2 class="dlh">${g ? 'Change this group' : 'New group'}</h2><p class="dlt">For a list you can follow. A helper can look after a whole group, also after who joins it later.</p><label for="gn" class="vh">Name of the group</label><input id="gn" class="fd" autocomplete="off" maxlength="60" placeholder="Its name" value=${name} style="width:100%" oninput=${(_e, f) => { name = f.value; again() }}>
<div class="rwo" role="group" aria-label="Who is in it">${here.map((c) => html`<label><input type="checkbox" ?checked=${on.has(String(c.id))} onchange=${(_e, b) => { if (b.checked) on.add(String(c.id)); else on.delete(String(c.id)); again() }}>${creature(c, 26)}${nameOf(c)}</label>`)}</div>
<div class="dlb">${g ? html`<button type="button" class="tx" style="color:var(--danger);margin-right:auto" onclick=${() => close({ gone: true })}>Remove the group</button>` : ''}<button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!name.trim() || !on.size} onclick=${() => close({ name: name.trim(), members: here.filter((c) => on.has(String(c.id))).map((c) => c.id) })}>Save</button></div>` })
  if (!v) return false
  const ok = await did(() => (v.gone ? del(`/groups/${g.id}`) : g ? saveGroup(g.id, g.members.map((m) => m.id).filter((id) => here.some((c) => c.id === id)), v.members, v.name === g.name ? undefined : v.name) : post('/groups', v)), v.gone ? 'The group is gone. Its agents live on.' : 'Saved.')
  if (ok) await cx.reload()
  return ok
}
