// Talks: the rooms of several that are for no project (#/talks). The list is that of the projects, see projects-list.js.
import { chat, loadChat, onChat } from '../lib/chat.js'
import { askPlaces, house } from '../lib/house.js'
import { talksOf } from './projects-list.js'

let off = null
export default {
  css: 'projects',
  // which room is for a project is known once the projects are
  async load(cx) { off ??= onChat(() => cx.draw()); await Promise.all([chat.loaded ? null : loadChat(), house.projects ? null : askPlaces()]); return {} },
  leave() { off?.(); off = null },
  view: (cx) => talksOf(cx),
}
