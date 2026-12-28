// The one agent that looks after the home: who it is, whether its person still has to choose one, and what it is there for.
// A house from before this has no such agent and is never asked.
import { creature } from './creature.js'
import { house, living, nameOf } from './house.js'
import { icon } from './ui.js'
import { html } from './view.js'

/** How somebody new looks who will look after the home, as the house has it (home.ts). */
export const LOOK = { colour: '#F7D35E', body: { shape: 'friend2', sign: 'friend' } }
export const caretaker = () => living().find((c) => c.home) ?? null
/** Those who could: they live here in this house, all the time, and hear their person. The first one has been here longest. */
export const could = () => living().filter((c) => typeof c.id === 'number' && !c.host && !c.temp && !c.onTask && c.mode !== 'alone' && !c.copyOf)
/** Whether its person has to be asked: nobody does it, they did not say later, and somebody lives here. */
export const asks = () => !!house.home && house.home.creature === null && !house.home.later && !caretaker() && could().length > 0
/** The line that leads to the question. */
export const askLine = (cx) => (asks() ? html`<a class="ntc info ctk" key="caretaker" href=${cx.href('evo')}>${creature(could()[0], 30, { awake: true })}<span class="ckw"><b>Who looks after your home?</b> One agent can find the right ones for your work and help those that are stuck. ${nameOf(could()[0])} could do it.</span>${icon('M8 4l6 6-6 6', 18)}</a>` : '')
