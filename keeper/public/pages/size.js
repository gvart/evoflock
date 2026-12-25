// How much of the app is shown: one creature, a small team or a whole lab. Nothing is lost in a smaller one.
import { creature } from '../lib/creature.js'
import { chosen, nameOf } from '../lib/house.js'
import { SIZES, chosenSize, saveSize, size } from '../lib/look.js'
import { sky } from '../lib/parts.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

// who stands in the picture: [colour, shape, sign, from the left in %, from the bottom in %, turned, width]
const WHO = {
  one: [['#FF9ECF', 'maker', 'explorer', 50, 24, 0, 115]],
  team: [['#EBB878', 'finisher', 'finisher', 24, 18, -8, 78], ['#FF9ECF', 'maker', 'explorer', 50, 24, 0, 92], ['#A9B8FE', 'born', 'friend', 76, 18, 8, 75]],
  lab: [['#F0B09A', 'dreamer', 'nightowl', 50, 70, 5, 58], ['#A5D88C', 'daring', 'explorer', 35, 64, -12, 58], ['#8FD9C4', 'explorer', 'dreamer', 28, 41, -9, 60], ['#F7D35E', 'maker', 'friend', 43, 46, 3, 60], ['#F08A9B', 'calm', 'explorer', 58, 46, -4, 60], ['#7FB8F0', 'friend', 'finisher', 73, 40, 10, 60], ['#7FD0C2', 'friend', 'nightowl', 9, 9, -14, 62], ['#F0A07A', 'dreamer', 'explorer', 23, 15, -9, 62], ['#B7D36A', 'calm', 'finisher', 37, 19, -4, 62], ['#C6A4FF', 'daring', 'nightowl', 50, 21, 0, 62], ['#FF9ECF', 'maker', 'explorer', 63, 19, 4, 62], ['#EBB878', 'finisher', 'finisher', 77, 15, 9, 62], ['#A9B8FE', 'born', 'friend', 91, 9, 14, 62]],
}
const LINE = { one: 'One agent that works for you and gets better.', team: 'A few who share your work, and get better every week.', lab: 'Many teams at once. Breed, test and compare.' }
const WHAT = {
  one: ['It has days, thoughts and a story. You talk to it, and give it jobs.', 'Its head sits at the bottom of every page: press it to write.', 'No teams, no tests, no breeding.'],
  team: ['They share projects and talk in rooms.', 'They practise what they are worst at, and are tested on it.', 'You see what got better, and can always go back.'],
  lab: ['Breed new ones for a goal, and keep the best.', 'Experiments: two groups, one rule changed.', 'Open one of them, and its story, mind and versions join the menu.'],
}
/** The menu of a size, and what the one before it does not have. */
const menu = (name) => ({ one: [name, 'Story', 'Mind', 'Jobs', 'Whiteboards', 'Settings'], team: [name, 'Story', 'Mind', 'Versions', 'Jobs', 'Team', 'Train', 'Talk', 'Whiteboards', 'Settings'], lab: ['Everyone', 'Jobs', 'Lab', 'Talk', 'Whiteboards', 'Settings'] })
const more = (all, s) => { const before = { one: all.one, team: all.one, lab: all.team }[s]; return (t) => !before.includes(t) }

export default {
  css: true,
  view(cx) {
    const now = size(), phone = isPhone(), all = menu(nameOf(chosen()) || 'Its name'), fresh = more(all, now), k = phone ? 0.42 : 1
    return frame(cx, { title: 'How much do you want to see?', line: 'The same app in three sizes.', body: html`<div class="szg" role="group" aria-label="Size of the app">${SIZES.map((s) => html`<button type="button" class="szc" key=${s.id} aria-pressed=${String(s.id === now)} onclick=${() => did(() => saveSize(s.id))}>${sky(phone ? 108 : 250, WHO[s.id].map(([colour, shape, second, x, y, turn, w]) => html`<span class="szp" style=${`left:${x}%;bottom:${y}%;transform:translateX(-50%) rotate(${turn}deg)`}>${creature(null, Math.round(w * k), { colour, awake: true, body: { shape, second } })}</span>`))}<span class="szt"><b>${s.name}</b><span>${LINE[s.id]}</span></span><span class="szk" aria-hidden="true">${s.id === now ? icon('check', 17, 2.6) : ''}</span></button>`)}</div>
<section class="szi" aria-live="polite">${phone ? '' : html`<div><h2 class="lab">Your menu</h2><div class="szm">${all[now].map((t) => html`<span class=${now !== 'one' && fresh(t) ? 'zn' : ''}>${t}</span>`)}</div></div>`}<div><h2 class="lab">${SIZES.find((s) => s.id === now).name}</h2><ul>${WHAT[now].map((t) => html`<li>${t}</li>`)}</ul></div></section>
<div class="tg sze"><a class="btn pri" href=${now === 'lab' ? cx.href('everyone') : cx.href('home')}>${now === 'lab' ? 'See everyone' : 'See its home'}</a>${chosenSize() ? html`<button type="button" class="tx" onclick=${() => did(() => saveSize(null), 'It follows how many live here now.')}>Let it follow how many live here</button>` : html`<p class="sm" role="status">Right now it follows how many live here.</p>`}<p class="sm">Change it whenever you like. Nobody is lost: the others live on, you only see fewer pages.</p></div>` })
  },
}
