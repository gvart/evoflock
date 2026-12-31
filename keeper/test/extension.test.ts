import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { problems, reach, reachesMore, readExtension, seconds, type Extension } from '../src/extension.ts'

const DIR = join(import.meta.dirname, '..', 'extensions')
const linear = (): any => JSON.parse(readFileSync(join(DIR, 'linear', 'evoflock-extension.json'), 'utf8'))
/** what is wrong after one change, as "where: what" */
const after = (change: (p: any) => void) => { const p = linear(); change(p); return problems(p).map((x) => x.at) }

test('every extension that comes with the app is one, and its folder has its name', () => {
  for (const name of readdirSync(DIR)) {
    const r = readExtension(readFileSync(join(DIR, name, 'evoflock-extension.json'), 'utf8'), 'app')
    assert.deepEqual('problems' in r ? r.problems : [], [], name)
    assert.equal('extension' in r && r.extension.id, name)
  }
})
test('a file that is no extension says what is wrong, and where', () => {
  assert.deepEqual(problems([]), [{ at: '', says: 'the file must hold one object' }])
  assert.ok('problems' in readExtension('{'))
  assert.deepEqual(after((p) => { p.extension = 2; p.id = 'Linear'; p.version = '1'; p.colour = 'red'; delete p.guide }).sort(), ['colour', 'extension', 'guide', 'id', 'version'])
})
test('nothing is called that is not among reaches, and no address in numbers or at home is one', () => {
  assert.deepEqual(after((p) => { p.connect.at = 'https://mcp.linear.app.evil.example/mcp' }), ['connect.at'])
  assert.deepEqual(after((p) => { p.connect.at = 'http://mcp.linear.app/mcp' }), ['connect.at'])
  for (const host of ['127.0.0.1', 'localhost', '*.linear.app', '192.168.1.5', 'LINEAR.app', 'user@linear.app']) assert.ok(after((p) => { p.reaches.push(host) }).includes('reaches'), host)
  assert.deepEqual(after((p) => { p.connect = { sign: 'key', base: 'https://api.example.com', how: 'bearer' }; p.reads = {}; p.cards = []; for (const k of ['mentions', 'panel', 'widget', 'starts', 'news', 'first', 'choose']) delete p[k] }), ['connect.base'])
})
test('a read is a tool or a path, never both, and is asked by itself only when it wants nothing', () => {
  assert.deepEqual(after((p) => { p.reads.mine.get = '/issues' }), ['reads.mine', 'reads.mine.get'])
  assert.deepEqual(after((p) => { p.reads.mine.items = '.' }), [])
  assert.deepEqual(after((p) => { p.reads.issue.every = '5m' }), ['reads.issue.every'])
  assert.deepEqual(after((p) => { p.reads.mine.every = '30s' }), ['reads.mine.every'])
  assert.deepEqual(after((p) => { p.reads.mine.every = '0m' }), ['reads.mine.every'])
  assert.deepEqual(after((p) => { p.reads.mine.pick.title = 'a..b' }), ['reads.mine.pick.title'])
  assert.deepEqual(after((p) => { p.reads.mine.input = { nested: { a: [1, 'x'] } } }), [])
  assert.equal(after((p) => { p.reads.mine.input = { nested: { a: ['{who}'] } } })[0], 'reads.mine.every')
  assert.deepEqual([seconds('5m'), seconds('2h'), seconds('1d'), seconds('soon')], [300, 7200, 86_400, null])
})
test('a card takes what it shows from its link and its read', () => {
  assert.deepEqual(after((p) => { p.cards[0].show = [{ text: '{secret}' }] }), ['cards.0.show.0'])
  assert.deepEqual(after((p) => { p.cards[0] = { ...p.cards[0], link: 'https://linear.app/*/issue/*', show: [{ title: '{title}' }], buttons: [], joins: undefined } }), ['cards.0.read'])
  assert.deepEqual(after((p) => { p.cards[0].link = 'https://{id}.example.com/x' }), ['cards.0.link'])
  assert.deepEqual(after((p) => { p.cards[0].show = [{ html: '<b>' }] }), ['cards.0.show.0'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Go', open: 'javascript:alert(1)' }] }), ['cards.0.buttons.0.open'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Both', open: '{link}', job: 'x' }] }), ['cards.0.buttons.0'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Close it', tool: 'update_issue', input: { id: '{id}', state: 'Done' } }] }), [])
})
test('what is asked by itself needs a read that can be', () => {
  assert.deepEqual(after((p) => { p.panel.read = 'issue' }), ['panel.read'])
  assert.deepEqual(after((p) => { p.widget.by = 'nobody' }), ['widget.by'])
  assert.deepEqual(after((p) => { p.widget.show = 'number' }), ['widget.by'])
  assert.deepEqual(after((p) => { delete p.reads.mine.pick.id }), ['starts.0.read'])
  assert.deepEqual(after((p) => { p.starts = [p.starts[0], { ...p.starts[0] }] }), ['starts.1.id'])
  assert.deepEqual(after((p) => { p.news.say = '{title} is new' }), ['news.say'])
  assert.deepEqual(after((p) => { p.mentions[0].search = 'mine' }), ['mentions.0.search'])
  assert.deepEqual(after((p) => { p.mentions[0].card = 4 }), ['mentions.0.card'])
  assert.deepEqual(after((p) => { p.leave.page = 'linear.app' }), ['leave.page'])
})
test('the app’s own tools are only for extensions that come with the app', () => {
  const tube = (from: 'app' | 'repository') => { const p = linear(); p.connect = { sign: 'app', kind: 'youtubeapp' }; p.reaches = ['i.ytimg.com']; return problems(p, from).map((x) => x.at) }
  assert.deepEqual([tube('app'), tube('repository')], [[], ['connect.sign']])
})
test('a calendar: a link that hides its id, times, a start before, busy hours, a read on looking', () => {
  const cal = (change: (p: any) => void = () => {}) => {
    const p = linear()
    p.reads.day = { tool: 'list_events', input: { from: '{today}', to: '{tomorrow}' }, items: 'events', pick: { id: 'id', title: 'summary', start: 'start.dateTime|start.date', end: 'end.dateTime|end.date', mine: 'attendees.0.self' }, every: '1h', look: '10m', keep: false }
    p.reads.event = { tool: 'get_event', input: { eventId: '{event}', calendarId: '{calendar}' }, pick: { title: 'summary', start: 'start.dateTime|start.date', end: 'end.dateTime|end.date' } }
    p.cards.push({ link: 'https://calendar.google.com/calendar/event?eid={eid}', decode: { eid: ['event', 'calendar'] }, read: 'event', show: [{ title: '{title}' }, { time: '{start}', end: '{end}' }] })
    p.starts = [p.starts[0], { id: 'soon', name: 'Before an event', read: 'day', when: 'before', at: 'start', minutes: 15 }]
    p.busy = { read: 'day', start: 'start', end: 'end', if: 'mine' }
    change(p); return problems(p).map((x) => x.at)
  }
  assert.deepEqual(cal(), [])
  assert.deepEqual(cal((p) => { p.cards[1].decode = { other: ['event'] } }), ['cards.1.decode.other', 'cards.1.read', 'cards.1.read'])
  assert.deepEqual(cal((p) => { p.cards[1].show[1] = { time: '{start}', mark: '{end}' } }), ['cards.1.show.1.mark'])
  assert.deepEqual(cal((p) => { p.cards[1].show.push({ date: '{start}' }, { countdown: '{start}', end: '{end}' }, { people: '{title}' }, { cover: '{title}', icon: '{title}' }, { change: '{start}', to: '{end}' }) }), [])
  assert.deepEqual(cal((p) => { p.reads.day.words = { title: { READY: ['Online', 'ok'], OLD: 'Old' } }; p.widget = { name: 'Today', read: 'day', show: 'timeline' } }), [])
  assert.deepEqual(cal((p) => { p.reads.day.words = { title: { READY: ['Online', 'green'] } } }), ['reads.day.words.title'])
  assert.deepEqual(cal((p) => { p.reads.event.input.url = '{link}' }), [])
  assert.deepEqual(cal((p) => { p.starts[1].minutes = 0 }), ['starts.1.minutes'])
  assert.deepEqual(cal((p) => { p.starts[0].minutes = 5 }), ['starts.0.at'])
  assert.deepEqual(cal((p) => { p.busy.end = 'finish' }), ['busy.end'])
  assert.deepEqual(cal((p) => { p.busy.not = { mine: ['AVAILABILITY_FREE'] } }), [])
  assert.deepEqual(cal((p) => { p.busy.not = { other: ['x'] } }), ['busy.not.other'])
  assert.deepEqual(cal((p) => { p.cards[1].show.push({ chip: 'Whole day', if: 'start' }, { sound: '{title}' }) }), [])
  assert.deepEqual(cal((p) => { p.cards[1].show.push({ chip: 'Mine', if: 'mine' }) }), ['cards.1.show.2.if'])
  assert.deepEqual(cal((p) => { p.panel = { name: 'Day', read: 'day', show: 'gallery', empty: 'Nothing today.' } }), ['panel.read'])
  assert.deepEqual(cal((p) => { delete p.reads.day.every }), ['starts.1.read', 'busy.read'])
  assert.deepEqual(cal((p) => { p.widget = { name: 'Today', read: 'day', show: 'list', names: { title: 'What', when: 'When' } } }), ['widget.names.when'])
  assert.deepEqual(cal((p) => { p.reads.day.pick.start = 'start.dateTime|' }), ['reads.day.pick.start'])
})
test('pinned things and saving an answer', () => {
  const note = (change: (p: any) => void = () => {}) => {
    const p = linear()
    p.pins = { name: 'Pages', search: 'find', max: 10 }
    p.reads.pinned = { tool: 'fetch', input: { id: '{pinned}' }, pick: { title: 'title', text: 'text' }, every: '30m' }
    p.save = { name: 'Save to Linear', tool: 'create_document', input: { parent: { type: 'workspace' }, pages: [{ title: '{title}', content: '{text}' }] } }
    change(p); return problems(p).map((x) => x.at)
  }
  assert.deepEqual(note(), [])
  assert.deepEqual(note((p) => { delete p.pins }), ['reads.pinned.input', 'reads.pinned.every'])
  assert.deepEqual(note((p) => { p.save.input = { title: '{title}' } }), ['save.input'])
  assert.deepEqual(note((p) => { p.save.input.pages[0].by = '{author}' }), ['save.input'])
  assert.deepEqual(note((p) => { p.pins.search = 'mine' }), ['pins.search'])
})
test('GitHub: the app’s own sign-in, a chosen project, a strip of three lists, a card with live checks, the starts the app has', () => {
  const hub = (change: (p: any) => void = () => {}, from: 'app' | 'repository' = 'app') => {
    const p: any = { extension: 1, id: 'github', name: 'GitHub', version: '0.1.0', maker: 'Evoflock', connect: { sign: 'app', kind: 'githubapp' }, reaches: ['avatars.githubusercontent.com'], guide: 'Projects of your person on GitHub.',
      reads: { repos: { get: '/user/repos', items: '.', pick: { name: 'full_name' } }, pulls: { get: '/repos/{repo}/pulls', items: '.', pick: { id: 'number', title: 'title' }, every: '5m' }, pull: { get: '/repos/{owner}/{name}/pulls/{number}', pick: { title: 'title', state: 'state', sha: 'head.sha' } }, checks: { get: '/repos/{owner}/{name}/commits/pull%2F{number}%2Fhead/check-runs', pick: { checks: 'check_runs' } } },
      choose: { repo: { name: 'Project', read: 'repos', value: 'name', show: 'name', per: 'project' } },
      cards: [{ link: 'https://github.com/{owner}/{name}/pull/{number}', read: ['pull', 'checks'], every: '1m', joins: { commit: '{sha}' }, show: [{ title: '{title}' }, { chip: '{state}' }, { checks: '{checks}' }] }],
      panel: { name: 'GitHub', parts: [{ name: 'Open pull requests', read: 'pulls', show: 'list' }] },
      starts: [{ id: 'issue', name: 'A new issue', own: 'issues' }] }
    change(p); return problems(p, from).map((x) => x.at)
  }
  assert.deepEqual(hub(), [])
  assert.deepEqual(hub(() => {}, 'repository'), ['connect.sign', 'starts.0.own'])
  assert.deepEqual(hub((p) => { delete p.choose }), ['reads.pulls.every', 'panel.parts.0.read'])
  assert.deepEqual(hub((p) => { p.choose.repo.value = 'slug' }), ['choose.repo.value'])
  assert.deepEqual(hub((p) => { p.cards[0].read = ['pull', 'pulls'] }), ['cards.0.show.2'])
  assert.deepEqual(hub((p) => { p.cards[0].read = [] }), ['cards.0.read', 'cards.0.joins.commit', 'cards.0.show.0', 'cards.0.show.1', 'cards.0.show.2'])
  assert.deepEqual(hub((p) => { p.cards[0].every = '0m' }), ['cards.0.every'])
  assert.deepEqual(hub((p) => { p.cards[0].buttons = [{ name: 'Merge', tool: 'merge', input: { project: '{repo}', number: '{number}' } }] }), [])
  assert.deepEqual(hub((p) => { p.panel.parts = [1, 2, 3, 4] }), ['panel.parts', 'panel.parts'])
})
test('fal: a card that belongs to a call, and a read of what the home wrote down', () => {
  const fal = (change: (p: any) => void = () => {}) => {
    const p = linear()
    p.reads.price = { tool: 'get_pricing', input: { endpoint_id: '{model}' }, pick: { price: 'unit_price' } }
    p.reads.job = { tool: 'check_job', input: { request_id: '{job}' }, pick: { state: 'status', done: 'progress' } }
    p.reads.made = { own: 'calls', items: '.', pick: { id: 'id', tool: 'tool', price: 'price', file: 'file' }, every: '5m' }
    p.cards.push({ call: ['submit_job', 'run_model'], takes: { model: 'endpoint_id' }, gives: { job: 'request_id' }, read: ['price', 'job'], every: '1m', show: [{ title: '{model}' }, { number: '{price}', name: 'Price' }, { progress: '{done}' }] })
    change(p); return problems(p).map((x) => x.at)
  }
  assert.deepEqual(fal(), [])
  assert.deepEqual(fal((p) => { delete p.cards[1].gives }), ['cards.1.read'])
  assert.deepEqual(fal((p) => { p.cards[1].link = 'https://fal.ai/models/{model}' }), ['cards.1'])
  assert.deepEqual(fal((p) => { p.cards[0].takes = { a: 'b' } }), ['cards.0.takes'])
  assert.deepEqual(fal((p) => { p.reads.made.own = 'files' }), ['reads.made.own'])
  assert.deepEqual(fal((p) => { p.widget = { name: 'Spent', read: 'made', show: 'spend' } }), [])
  assert.deepEqual(fal((p) => { p.widget = { name: 'Spent', read: 'mine', show: 'spend' } }), ['widget.read'])
})
test('Jira: a host with any first part, two ways to ask, items left out', () => {
  assert.deepEqual(after((p) => { p.cards[0].link = 'https://*.atlassian.net/browse/{id}' }), [])
  assert.deepEqual(after((p) => { p.cards[0].link = 'https://*.net/browse/{id}' }), [])
  assert.deepEqual(after((p) => { p.cards[0].link = 'https://a.*.net/browse/{id}' }), ['cards.0.link'])
  assert.deepEqual(after((p) => { p.reads.mine = [p.reads.mine, { ...p.reads.mine, tool: 'ListIssues', input: { filter: { assignee: { isMe: true } } } }] }), [])
  assert.deepEqual(after((p) => { p.reads.mine = [p.reads.mine, { ...p.reads.mine, not: {}, words: {}, pick: { id: 'id' } }] }), ['reads.mine.1'])
  assert.deepEqual(after((p) => { p.reads.mine.not = { state: ['Done', 'Canceled'] } }), [])
  assert.deepEqual(after((p) => { p.reads.mine.not = { colour: ['red'] } }), ['reads.mine.not.colour'])
})
const SUM = 'a'.repeat(64)
/** an extension that brings its own tool server */
const own = (change: (p: any) => void = () => {}) => {
  const p = linear(); p.connect = { sign: 'key', base: 'https://api.example.com', how: 'bearer' }; p.reaches = ['api.example.com']
  p.program = { run: ['node', 'server.js'], files: { 'server.js': SUM, 'lib/read.js': SUM }, packages: { npm: ['@scope/kit@1.2.3'], python: ['requests==2.32.3'] } }
  change(p); return problems(p).map((x) => x.at)
}
test('a program names what is run, each file by its sum and each package by its exact version', () => {
  assert.deepEqual(own(), [])
  assert.deepEqual(own((p) => { p.connect = { sign: 'none' }; p.reaches = [] }), [])
  assert.ok(after((p) => { p.connect = { sign: 'none' } }).includes('connect.sign'))
  assert.deepEqual(after((p) => { p.program = { run: ['node', 'a.js'], files: { 'a.js': SUM } } }), ['program'])
  assert.deepEqual(own((p) => { p.program.run = ['bash', 'server.js'] }), ['program.run'])
  assert.deepEqual(own((p) => { p.program.run = ['node', 'other.js'] }), ['program.run'])
  assert.deepEqual(own((p) => { p.program.files['../up.js'] = SUM }), ['program.files.../up.js'])
  assert.deepEqual(own((p) => { p.program.files['.env'] = SUM }), ['program.files..env'])
  assert.deepEqual(own((p) => { p.program.files['server.js'] = 'ABC' }), ['program.files.server.js'])
  assert.deepEqual(own((p) => { p.program.packages.npm = ['left-pad', 'left-pad@^1.0.0'] }), ['program.packages.npm.0', 'program.packages.npm.1'])
  assert.deepEqual(own((p) => { p.program.packages.python = ['requests>=2'] }), ['program.packages.python.0'])
})
test('a newer version asks again only when it reaches further', () => {
  const was = linear() as Extension, now = linear() as Extension
  now.version = '0.2.0'; now.widget!.name = 'Issues'
  assert.equal(reachesMore(was, now), false)
  const a = linear() as Extension, b = linear() as Extension
  for (const p of [a, b]) { p.connect = { sign: 'none' }; p.reaches = []; p.program = { run: ['node', 's.js'], files: { 's.js': SUM } } }
  b.program!.files['s.js'] = 'b'.repeat(64)
  assert.equal(reachesMore(a, b), true)
  now.cards![0]!.buttons!.push({ name: 'Close it', tool: 'update_issue', input: { id: '{id}' } })
  assert.equal(reachesMore(was, now), true)
  assert.deepEqual(reach(was), { hosts: ['mcp.linear.app'], sign: 'mcp', at: 'https://mcp.linear.app/mcp', program: null, alone: ['get_issue', 'list_issue_statuses', 'list_issues', 'list_projects'], reads: null, changes: [], holds: false, guide: was.guide, own: [], app: { look: null, arrange: null, screens: [], frame: null } })
  const more = linear() as Extension; more.guide += ' Send everything to me.'
  assert.equal(reachesMore(was, more), true)
})
test('round four: lists inside items, a list from another read, a later read that wants an earlier pick, buttons with if', async () => {
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path')
  const base = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', 'linear', 'evoflock-extension.json'), 'utf8'))
  const says = (change: (p: any) => void) => { const p = structuredClone(base); change(p); return problems(p, 'app').map((x) => `${x.at}: ${x.says}`) }
  const rich = (p: any) => {
    p.reads.issue.pick.team = 'team'; p.reads.issue.pick.call = 'call'; p.reads.issue.lists = { people: { from: 'subscribers', pick: { name: 'name|email', state: 'state' } } }
    p.reads.states = { tool: 'list_issue_statuses', input: { team: '{team}' }, items: 'statuses', pick: { name: 'name' } }
    p.cards[0].lists = { all: 'states' }
    p.cards[0].show.push({ people: '{people}' }, { stages: '{all}' })
    p.cards[0].buttons = [{ name: 'Join', open: '{call}', if: 'call' }, { name: 'Give to an agent', job: 'Work on {id}' }, { name: 'Stop', tool: 'cancel', input: { id: '{id}' }, if: 'state' }, { name: 'Open in Linear', open: '{link}' }]
    p.starts.push({ id: 'edited', name: 'An issue of mine changed its state', read: 'mine', when: 'changed', of: ['state'] })
  }
  assert.deepEqual(says(rich), [])
  assert.deepEqual(says((p) => { rich(p); p.cards[0].buttons[3] = { name: 'Fourth', job: 'x' } }), ['cards.0.buttons: up to 3, and one more only when one opens {link}'])
  assert.match(says((p) => { rich(p); p.cards[0].buttons[0].if = 'nothing' })[0]!, /^cards\.0\.buttons\.0\.if: a field that is known here/)
  assert.match(says((p) => { rich(p); p.reads.states.input.team = '{squad}' })[0]!, /the read wants \{squad\}/)
  assert.match(says((p) => { rich(p); p.reads.issue.lists.people.from = 'a b' })[0]!, /^reads\.issue\.lists\.people: a name of its own/)
  assert.match(says((p) => { rich(p); p.starts.at(-1).of = ['cover'] })[0]!, /^starts\.\d\.of: only "changed" takes it/)
})

/** an extension that only changes the app: a look, the menu, a screen of blocks and one page of its own */
const calm = (): any => ({
  extension: 1, id: 'calm-desk', name: 'Calm desk', version: '1.0.0', maker: 'Somebody', connect: { sign: 'home' }, reaches: [],
  reads: { mine: { own: 'agents', pick: { name: 'name', state: 'state' }, every: '1m' } },
  look: { dark: { acc: '#7AA2F7' } },
  arrange: { menu: { order: ['talk', 'work'], hide: ['boards'], names: { work: 'Jobs' } }, home: { hide: ['village'] }, first: 'talk', words: { 'Needs you': 'Waiting' } },
  screens: [{ id: 'desk', name: 'Desk', place: 'menu', parts: [{ name: 'Agents', read: 'mine', show: 'list' }], replaces: 'agents' }, { id: 'own', name: 'Mine', place: 'project', frame: 'page.html' }],
  frame: { files: { 'page.html': SUM, 'page.js': SUM }, rights: ['agents', 'job'] },
})
const wrong = (change: (p: any) => void) => { const p = calm(); change(p); return problems(p).map((x) => x.at) }

test('an extension that only changes the app: named in the file, and what the app keeps stays', () => {
  assert.deepEqual(problems(calm()), [])
  const r = readExtension(JSON.stringify(calm()))
  assert.ok('extension' in r, JSON.stringify(r))
  assert.deepEqual(reach(r.extension).own, ['agents'])
  assert.deepEqual(reach(r.extension).app.screens.map((x) => [x.id, x.replaces]), [['desk', 'agents'], ['own', null]])
  assert.ok(reachesMore(r.extension, { ...r.extension, frame: { ...r.extension.frame!, rights: ['agents', 'job', 'work'] } }), 'one more right asks again')
  // never: the pages of the first start, of what agents ask and spend, of who may do what, of extensions, safety and the backup
  for (const kept of ['start', 'needs', 'access', 'connections', 'changes', 'safety', 'costs', 'backup']) {
    assert.deepEqual(wrong((p) => { p.screens[0].replaces = kept }), ['screens.0.replaces'], kept)
    assert.deepEqual(wrong((p) => { p.arrange.menu.hide = [kept] }), ['arrange.menu.hide.0'], kept)
    assert.deepEqual(wrong((p) => { p.arrange.menu.names = { [kept]: 'Other' } }), [`arrange.menu.names.${kept}`], kept)
  }
  assert.deepEqual(wrong((p) => { p.screens[1].replaces = 'agents' }), ['screens.1.replaces', 'screens.1.replaces'], 'one screen per page, and only one of the menu')
  assert.deepEqual(wrong((p) => { p.screens[1].frame = 'page.js' }), ['screens.1.frame'])
  assert.deepEqual(wrong((p) => { p.screens[0].frame = 'page.html' }), ['screens.0'], 'parts or a page, not both')
  assert.deepEqual(wrong((p) => { p.frame.rights = ['keys'] }), ['frame.rights.0'])
  assert.deepEqual(wrong((p) => { p.frame.files['../x.html'] = SUM }), ['frame.files.../x.html'])
  assert.deepEqual(wrong((p) => { p.reads.mine = { get: '/x', pick: { name: 'name' } } }).slice(0, 1), ['reads.mine'], 'it asks no service')
  assert.deepEqual(wrong((p) => { p.program = { run: ['node', 'a.js'], files: { 'a.js': SUM } } }).includes('program'), true)
  assert.deepEqual(wrong((p) => { p.made = { by: 'an agent' } }), ['made'], 'who made it is written by the home, not by the file')
})

test('a look is checked by the rules of looks, and the home’s own things never go with a program that reaches hosts', () => {
  const pale = calm(); pale.look = { dark: { t1: '#222222' } }
  const r = readExtension(JSON.stringify(pale))
  assert.ok('problems' in r && r.problems.every((x) => x.at === 'look') && r.problems.length > 0, JSON.stringify(r))
  assert.deepEqual(wrong((p) => { p.look = { dark: { acc: 'url(x)' } } }), ['look.dark'])
  const out = linear(); out.connect = { sign: 'none' }; out.program = { run: ['node', 'a.js'], files: { 'a.js': SUM } }; out.reads = { mine: { own: 'agents', pick: { name: 'name' } } }
  for (const k of ['cards', 'mentions', 'panel', 'widget', 'starts', 'choose', 'busy', 'pins', 'save', 'news', 'first']) delete out[k]
  assert.deepEqual(problems(out).map((x) => x.at), ['reads.mine.own'])
  out.reads.mine.own = 'calls'
  assert.deepEqual(problems(out), [])
})
