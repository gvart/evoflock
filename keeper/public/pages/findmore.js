// Extensions, "Find more": where more extensions come from. For now somebody's repository at GitHub (connections-repo.js), and the
// services the app knows itself.
import { get } from '../lib/api.js'
import { html } from '../lib/view.js'
import { frame, leads } from './app-frame.js'
import { fromRepository } from './connections-repo.js'
import { extensionTabs } from './extensions-tabs.js'

export default {
  css: true,
  async load(cx) { const [l, st] = await Promise.all([get('/extensions', cx.signal).catch((err) => { if (err.status === 401) throw err; return null }), get('/starts', cx.signal).catch(() => null)]); return { starts: st?.starts ?? [], extensions: l?.extensions ?? [], programs: l?.programs === true, untried: l?.untried === true, looks: l?.looks !== false, newer: l?.newer ?? {} } },
  view(cx) {
    return frame(cx, { title: 'Extensions', line: 'More of them: made by other people, or a service the app knows already.', tabs: extensionTabs(cx, 'more'), body: html`<div class="xfm">
${fromRepository(cx)}
<section class="bx">${leads(cx, 'connections', 'A service the app knows', 'GitHub, YouTube, a calendar, your own keys and more: connect one in a minute.', 'Connect')}</section></div>` })
  },
}
