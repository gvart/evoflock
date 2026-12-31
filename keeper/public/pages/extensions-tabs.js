// The three tabs of the Extensions page: what changes the app itself, the services that are connected, and where more come from.
//
//   frame(cx, { title: 'Extensions', tabs: extensionTabs(cx, 'app'), body })      'app' | 'services' | 'more'
import { utabs } from '../lib/parts.js'

export const extensionTabs = (cx, on) => utabs([
  { name: 'Your app', to: cx.href('changes'), on: on === 'app' }, { name: 'Services', to: cx.href('connections'), on: on === 'services' }, { name: 'Find more', to: cx.href('findmore'), on: on === 'more' },
], 'Extensions')
