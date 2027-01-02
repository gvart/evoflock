import { Refused } from './minds.ts'

/** The voices with which agents can speak without an account anywhere and without a cost: made for Piper, a program that speaks
 *  on this computer. Only those stand here whose terms let a film with them be shown in public and for money, in both things a
 *  voice is made from: the recordings, and the voice its training began with. Most voices of Piper fail the second: many began
 *  with Lessac's, whose recordings may not be used for money. Their cards say it (`card`).
 *
 *  Each is held to one version and its checksum. Its sample, for the card that asks for it, is public/voices/<id>.mp3, made with
 *  the voice itself; `wave` is how loud that is over its length. */
export type Voice = { id: string; name: string; /** as in a page's lang */ lang: 'en' | 'de' | 'ru'; /** after the name, on the card */ says: string; /** of one model with several: which */ speaker?: number
  path: string; model: string; config: string; /** of the model; MB */ mb: number; /** takes about as long as the text is, on a small computer longer */ slow?: true; /** what has to stand with a film made with it */ credit?: string; wave: string }
/** What the program takes, as it was measured in January 2027 for linux-x64. */
const PROGRAM_MB = 205
/** The version of its program that engine/src/speak.ts was made for: it reads the length of each sound out of it. */
export const PIPER = 'piper_tts==1.9.3'
const SITE = 'https://huggingface.co/rhasspy/piper-voices/resolve/8d2c956a41f53fda9e69322732b123196795ab29'
export const LANGUAGES: Record<Voice['lang'], string> = { en: 'English', de: 'German', ru: 'Russian' }
// the first of a language is the one to begin with
export const VOICES: readonly Voice[] = [
  { id: 'joe', name: 'Joe', lang: 'en', says: 'English, man', path: 'en/en_US/joe/medium/en_US-joe-medium', mb: 63, model: 'abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2', config: '9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56', wave: '1396115431111113375142441211111111' },
  { id: 'linda', name: 'Linda', lang: 'en', says: 'English, woman', path: 'en/en_US/ljspeech/high/en_US-ljspeech-high', mb: 114, slow: true, model: '5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a', config: '7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14', wave: '5983434211185465496236413559624111' },
  { id: 'cori', name: 'Cori', lang: 'en', says: 'British English, woman', path: 'en/en_GB/cori/high/en_GB-cori-high', mb: 114, slow: true, model: '470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903', config: '9e7fb5b5671612c22f3c81cbe46c1ae87b031a4632bcb509e499dad6f1e2adec', wave: '5741364874111652663953784557831111' },
  { id: 'thorsten', name: 'Thorsten', lang: 'de', says: 'German, man', speaker: 4, path: 'de/de_DE/thorsten_emotional/medium/de_DE-thorsten_emotional-medium', mb: 77, model: 'ac8452dff937ed5f796618f1752f808c725af386962248ad1f15413a4ffb09fc', config: '2f5517a5f92c5b6493851a75179cab8ecd3dd8b20e691a4f7fddfe7299fff9ac', wave: '4631433441211769431751424427243111' },
  { id: 'kerstin', name: 'Kerstin', lang: 'de', says: 'German, woman', path: 'de/de_DE/kerstin/medium/de_DE-kerstin-medium', mb: 63, model: 'c56d70475fb99248a20e60dafbcd107475e60d7e01deec18ba65201d288d015d', config: 'cf620f4fa16400f7e49d16b08fda3979d50f12d245870c0657e3b2e7ebf05081', credit: 'Voice: Kerstin for Piper, which began with the Hi-Fi TTS dataset (CC BY 4.0)', wave: '1176234312111111495264533412111111' },
  { id: 'denis', name: 'Denis', lang: 'ru', says: 'Russian, man', path: 'ru/ru_RU/denis/medium/ru_RU-denis-medium', mb: 63, model: '879bc365cb14d1380e3f5ed6044162ccf54c99f6161871569b7f830aec3ce841', config: '5891b94580ae739a8cdc5d17591db6800333f85164d13599aca893883d99b9eb', wave: '1274174311111159242322632434111111' },
]
export const voiceOf = (id: unknown): Voice | undefined => VOICES.find((v) => v.id === id)
/** What an agent may say: a language, or one of them by name. */
export function readVoice(x: unknown): string {
  const w = typeof x === 'string' ? x.trim().toLowerCase() : ''
  if (!Object.hasOwn(LANGUAGES, w) && !voiceOf(w)) throw new Refused(400, `there is a free voice for ${Object.entries(LANGUAGES).map(([k, n]) => `${n} (${k})`).join(', ')}: say one of these languages, or one of the voices ${VOICES.map((v) => v.id).join(', ')}`)
  return w
}
/** Whether this voice is one that was asked for. */
export const fits = (id: string, asked: string): boolean => id === asked || voiceOf(id)?.lang === asked
/** The one to begin with. */
export const firstOf = (asked: string): Voice => VOICES.find((v) => fits(v.id, asked))!
export const urlsOf = (v: Voice): { model: string; config: string } => ({ model: `${SITE}/${v.path}.onnx`, config: `${SITE}/${v.path}.onnx.json` })
/** What the card shows of each, the ones that were asked for first. */
export type VoiceShown = { id: string; name: string; says: string; wave: string; mb: number; card: string; slow?: true; credit?: string; /** of the language that was asked for */ fits?: true }
export const shown = (asked: string): VoiceShown[] => { const lang = voiceOf(asked)?.lang ?? asked
  return [...VOICES].sort((a, b) => Number(b.lang === lang) - Number(a.lang === lang)).map((v) => ({ id: v.id, name: v.name, says: v.says, wave: v.wave, mb: v.mb + PROGRAM_MB, card: `${SITE}/${v.path.slice(0, v.path.lastIndexOf('/'))}/MODEL_CARD`.replace('/resolve/', '/blob/'), ...(v.slow ? { slow: true as const } : {}), ...(v.credit ? { credit: v.credit } : {}), ...(v.lang === lang ? { fits: true as const } : {}) })) }
