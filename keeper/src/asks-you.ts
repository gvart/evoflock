// Whether a message an agent wrote as plain words asks its person for something, or only tells. Questions that are asked with
// `ask_person` have their own card and never come here. Where it is not clear it asks: one line too many is better than a
// question nobody sees. No model is asked, so it knows a question mark in any language, and requests without one in a few.

const CODE = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|`[^`\n]*`/g, LINK = /\bhttps?:\/\/[^\s)>\]]+/g
/** Headings and lines that are quoted: "## What went wrong?" is answered by what stands under it. */
const ASIDE = /^[ \t]*(?:#{1,6}[ \t]|>).*$/gm
/** Words of others; a question in them is marked, as the sentence around it can be one. */
const QUOTED = /“[^”\n]*”|„[^“”\n]*[“”]|«[^»\n]*»|"[^"\n]*"/g
const MARK = /[\p{L}\p{N}\p{Pe}\p{Pf}\p{Pd}\p{Po}\p{Extended_Pictographic}*_"'¿-]\s?[?？؟](?![\p{L}\p{N}=&:.])/u
/** What one says to be kind, and nobody has to answer. */
const KIND = /(?:\b(?:any|some)thing else|\bany (?:other |more )?questions|\bdoes that (?:help|answer)[^.!?\n]*|\bmake sense)\s?\?|\blet me know if (?:you (?:need|have|want|run into|notice|see)|any|some|there)[^.!?\n]*|\btell me if (?:any|some)thing[^.!?\n]*/giu
const OPENS = /(?:^|[.!?:,\n]\s*|\b(?:and|or|so|but) )(?:shall|should|may|can|could|will|would|do|does|did|is|are|which|what|who|when|where|how|why)\b[^.!?\n]*¿/iu
const LETTER = '(?<![\\p{L}\\p{N}])'
const WANTS = new RegExp(LETTER + '(?:' + [
  'please (?:tell|say|send|give|choose|pick|decide|confirm|check|approve|allow|connect|open|upload|share|add|answer|reply|write|let|look|try|sign|log|do)',
  'let me know (?:which|what|who|when|where|how|whether|if|your|once)', 'tell me (?:which|what|who|when|where|how|whether|if|your|once|yes)',
  'i(?:’|\')?(?:ll| will)? (?:still )?need (?:you to|your|from you|a (?:yes|decision|word|choice) from you)', '(?:waiting|wait|waits) for (?:your|you to|a yes)',
  '(?:reply|answer) with', 'it(?:’|\')?s? (?:is )?(?:up to you|your (?:call|choice|decision))', 'your (?:call|choice|decision)[.:]', '(?:choose|pick) (?:one|between)',
  'sag mir', 'gib mir', 'schick(?:e)? mir', 'bitte (?:sag|gib|schick|wähl|bestätig|entscheid|prüf|antwort)', '(?:ich )?brauche (?:von dir|deine?n?)',
  'скажи', 'пришли', 'выбери', 'подтверди', 'реши', 'дай знать', 'напиши мне', 'мне нужн\\p{L}* (?:тво|ваш|от тебя|от вас)',
].join('|') + ')', 'iu')

export function asksYou(text: string): boolean {
  const own = text.replace(CODE, ' ').replace(LINK, ' ').replace(ASIDE, '').replace(QUOTED, (q) => (/[?？؟]\W?$/u.test(q) ? '¿' : 'x')).replace(KIND, ' ')
  return MARK.test(own) || OPENS.test(own) || WANTS.test(own)
}
