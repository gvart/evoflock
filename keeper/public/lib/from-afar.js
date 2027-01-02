// The Lab works with who lives on this computer. Of one that lives on another computer of the home it takes a copy of the genes,
// as the file it would be given away as; that file lies with the files that were brought.
import { del, get, post } from './api.js'
import { byId } from './house.js'

/** Whether it lives, and on another computer. */
export const isFar = (id) => { const c = byId(id); return !!c?.host && !!c.alive }
/** The card of its copy here. Memories stay where it lives. One that lies here already and is the same is taken, not a second one. */
export async function copyHere(id) {
  const { genome } = await post('/genomes', await get(`/c/${id}/genome`)), { genomes } = await get('/genomes')
  const same = genomes.find((g) => g.id !== genome.id && g.mark === genome.mark && g.name === genome.name && !g.from && !g.files)
  if (!same) return genome
  await del(`/genomes/${genome.id}`)
  return same
}
