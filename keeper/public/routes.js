// Every page of the app, in one place. An address is  #/story  for a page of the house and  #/c/2/story/118  for a page of
// one creature; what comes after the page's name is the page's own (`cx.sub`, a list).
//
// To build a page, only its own files are touched: pages/<name>.js and pages/<name>.css (README.md says how).
import { house } from './lib/house.js'

const page = (name, title, menu, at, more = {}) => ({ name, title, menu, at, css: null, load: () => import(`./pages/${name}.js`), ...more })
/** Pages with the same `frame` stand in the same one (pages/app-frame.js): going from one to the other changes only what is inside. */
const SETTINGS = { frame: 'settings' }, ITS_SETTINGS = { frame: 'own' }, STORY = { frame: 'story' }, VERSIONS = { frame: 'versions' }, LAB = { frame: 'lab' }
/** `menu`: the entry that is marked while it is open. `at`: how far along it is; a page further on comes in from the right. */
const own = [
  page('home', '', 'home', 0), page('life', 'Its life', 'home', 10), page('day', 'Its day', 'home', 20), page('own', 'Its settings', 'own', 343, ITS_SETTINGS), page('model', 'Its model', 'own', 344, ITS_SETTINGS), page('limits', 'Its settings', 'own', 345, ITS_SETTINGS), page('controls', 'What it may do', 'own', 346, ITS_SETTINGS), page('steady', 'How steady it is', 'own', 347, ITS_SETTINGS),
  page('story', 'Story', 'story', 100, STORY), page('wake', 'One wake', 'story', 110, STORY), page('files', 'Its files', 'story', 120), page('canvas', 'Its canvas', 'story', 130), page('said', 'Said vs did', 'story', 140, STORY),
  page('mind', 'Mind', 'mind', 200), page('beliefs', 'What it believes', 'mind', 210), page('memories', 'Memories', 'mind', 220),
  page('its', 'A screen of an extension', 'its', 350), page('versions', 'Versions', 'versions', 300, VERSIONS), page('compare', 'Two versions', 'versions', 310, VERSIONS), page('genome', 'Its genome', 'versions', 320, VERSIONS), page('body', 'Its body', 'versions', 330, VERSIONS), page('checkup', 'Check-up', 'versions', 340, VERSIONS), page('practice', 'Practice', 'versions', 342),
].map((p) => ({ ...p, creature: true }))
const house_ = [
  page('front', 'Home', 'front', -200),
  page('xs', 'A screen of an extension', 'xs', -190),
  page('agents', 'Agents', 'agents', -100),
  page('draft', 'A draft', 'agents', -96), page('publish', 'Publish', 'agents', -94), page('manage', 'A published agent', 'agents', -95), page('evo', 'Who looks after your home?', 'agents', -92),
  page('work', 'Work', 'jobs', 395), page('jobs', 'A job', 'jobs', 400), page('projects', 'A project', 'jobs', 410), page('talks', 'Talks', 'talks', 408), page('starts', 'Automatic job', 'jobs', 420),
  page('daymany', 'One day for many', 'agents', -60), page('evolution', 'How they grow', 'agents', -50),
  page('lab-now', 'Lab', 'lab', 598, LAB), page('lab', 'Breed', 'lab', 600, LAB), page('untried', 'Drafts in the lab', 'lab', 605, LAB), page('breed', 'Breed towards a goal', 'lab', 610), page('mix', 'Mix two', 'lab', 620), page('newborn', 'Newborn', 'lab', 630), page('family', 'Family', 'lab', 640, LAB), page('lives', 'Lives', 'lab', 650, LAB), page('tests', 'Tests', 'lab', 660, LAB), page('benchmarks', 'Benchmarks', 'lab', 665, LAB),
  page('train', 'Train', 'lab', 670, LAB), page('version', 'New version', 'lab', 672), page('experiments', 'Experiments', 'lab', 680, LAB), page('village', 'Village', 'lab', 690, LAB), page('shared', 'Shared agents', 'lab', 694, LAB), page('agent', 'An agent from evoflock.com', 'lab', 695), page('brings', 'Files an agent brings', 'lab', 697), page('pair', 'Two agents from evoflock.com', 'lab', 696),
  page('needs', 'Needs you', 'talk', 698), page('talk', 'Talk', 'talk', 700), page('boards', 'Boards', 'talk', 710), page('whiteboards', 'Whiteboards', 'whiteboards', 720), page('sent', 'Files', 'talk', 722),
  page('house', 'More', 'more', 790),
  page('models', 'Models', 'settings', 820, SETTINGS), page('connections', 'Extensions', 'settings', 830, SETTINGS), page('access', 'Access', 'settings', 835, SETTINGS), page('computers', 'Environments', 'settings', 840, SETTINGS), page('app', 'Settings', 'settings', 800, SETTINGS), page('account', 'Evoflock account', 'settings', 847, SETTINGS), page('phone', 'Your phone', 'settings', 845, SETTINGS), page('temporary', 'Temporary agents', 'settings', 846, SETTINGS), page('features', 'Features', 'settings', 810, SETTINGS), page('changes', 'Extensions', 'settings', 812, SETTINGS), page('findmore', 'Extensions', 'settings', 831, SETTINGS), page('experimental', 'Experimental', 'settings', 860, SETTINGS), page('safety', 'Safety', 'settings', 850, SETTINGS), page('costs', 'Costs', 'settings', 855, SETTINGS),
  page('backup', 'Backup', 'settings', 890, SETTINGS), page('packages', 'Shared packages', 'settings', 892, SETTINGS), page('guide', 'How it works', 'guide', 900), page('arrive', 'Start from a backup', '', 955, { bare: true }), page('start', 'Welcome', '', 950, { bare: true }), page('new', 'New agent', '', 958), page('birth', 'Wake one more', '', 960),
]
export const PAGES = new Map([...own, ...house_].map((p) => [p.name, p]))

// the page Roles is a part of Access now: what followed in its address, and what follows there
const ofRoles = (sub) => (sub[0] === 'log' ? sub : ['helpers', ...sub])
/** The address of a page: href('story'), href('wake', { sub: 118 }), href('home', { c: 2 }). A page of a creature is of the one
 *  that is looked at when none is named. */
export function href(name, { c, sub } = {}) {
  if (name === 'roles') return href('access', { sub: ofRoles([sub ?? []].flat()) })
  const p = PAGES.get(name), tail = sub === undefined || sub === null ? '' : [].concat(sub).map((s) => `/${encodeURIComponent(s)}`).join('')
  if (!p) return '#/'
  if (!p.creature) return `#/${name}${tail}`
  const id = c ?? house.chosen ?? house.creatures.find((x) => x.alive)?.id ?? house.creatures[0]?.id
  return id === undefined || id === null ? '#/' : `#/c/${encodeURIComponent(id)}${name === 'home' && !tail ? '' : `/${name}${tail}`}`
}
// addresses of before 2027, in bookmarks and in older desktop apps: the page each one became. Those of BECAME keep what follows
const BECAME = { everyone: 'agents', morning: 'needs', inbox: 'needs' }
// what is a view of the page Agents now
const INTO = new Map([['team', []], ['team/day', ['days']], ['evolution', ['bodies']], ['agents/list', []]])
// the lists of jobs and of automatic jobs, and the form for a new job, are on the page Work; one job, one project and one that starts by itself keep their own
const toWork = (part) => (part[0] === 'jobs' && !/^\d+$/.test(part[1] ?? '')) || (part[0] === 'projects' && part.length > 1 && !/^\d+$/.test(part[1])) || (part[0] === 'starts' && part.length === 1)
const WAS = { now: 'home', project: 'files', saiddid: 'said', settings: 'own', all: 'agents', society: 'agents', nursery: 'birth', review: 'lives', setup: 'start', size: 'features' }
/** Where an address of before leads: {page, id, sub}, `page` null for the chat with that creature. Null when it is none of those. */
export function moved(hash) {
  const part = hash.replace(/^#\/?/, '').split(/[/?]/).filter(Boolean), own = part[0] === 'c', name = own ? part[2] : part[0]
  if (!name || (own && !/^[\w-]+$/.test(part[1]))) return null
  const id = own ? part[1] : undefined
  if (own && name === 'talk') return { page: null, id }
  if (toWork(part)) return { page: 'work', sub: part[0] === 'jobs' && part[1] === 'new' ? part.slice(1).map((x) => { try { return decodeURIComponent(x) } catch { return x } }) : [] }
  if (INTO.has(part.join('/'))) return { page: 'agents', sub: INTO.get(part.join('/')) }
  if (!own && name === 'roles') return { page: 'access', id, sub: ofRoles(part.slice(1)) }
  if (!own && BECAME[name]) return { page: BECAME[name], id, sub: part.slice(1) }
  if (WAS[name]) return { page: !own && name === 'settings' ? 'app' : WAS[name], id }
  return !own && PAGES.get(name)?.creature ? { page: name, id } : null
}
/** {page, id, sub} of an address, or null when there is no such page. */
export function read(hash) {
  const part = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s) } catch { return s } })
  if (part[0] === 'c' && part[1]) { const p = PAGES.get(part[2] ?? 'home'); return p?.creature ? { page: p, id: part[1], sub: part.slice(3) } : null }
  if (!part.length) return { page: null, id: null, sub: [] }
  const p = INTO.has(part.join('/')) || toWork(part) ? null : PAGES.get(part[0])
  return p && !p.creature ? { page: p, id: null, sub: part.slice(1) } : null
}
