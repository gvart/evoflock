// What somebody wrote for a job says that it comes back: "every morning", "each Monday at 9", "daily at 18:30".
const DAYS = { monday: 'mon', tuesday: 'tue', wednesday: 'wed', thursday: 'thu', friday: 'fri', saturday: 'sat', sunday: 'sun' }, NAMES = Object.keys(DAYS).join('|')
const ALL = Object.values(DAYS).join(), PARTS = { morning: '07:30', afternoon: '15:00', evening: '19:00', night: '22:00' }
const SAYS = new RegExp(`\\b(?:(?:every|each)\\s+(?:single\\s+)?(day|weekday|workday|weekend|${Object.keys(PARTS).join('|')}|${NAMES})(?:\\s+(${Object.keys(PARTS).join('|')}))?|on\\s+(weekdays|workdays|weekends|(?:${NAMES})s)|(daily)(?=\\s+at\\b|\\s*[.,;!?]|\\s*$))(?![\\w-])`, 'i')
/** { days, time } as the form of a job keeps them, or null where the words say nothing of the kind. */
export function often(text) {
  const m = SAYS.exec(text); if (!m) return null
  const what = (m[1] ?? m[3]?.replace(/s$/i, '') ?? 'day').toLowerCase(), part = [m[2]?.toLowerCase(), what].find((x) => x in PARTS)
  const days = DAYS[what] ?? (/^w(ee|or)kday$/.test(what) ? ALL.slice(0, 19) : what === 'weekend' ? 'sat,sun' : ALL)
  // a bare number is an hour only right after those words: "every morning at 8"
  const at = /^\s+at\s+(\d{1,2})(?:[:.](\d\d))?\s*([ap])?\.?(?:m\b)?/i.exec(text.slice(m.index + m[0].length)) ?? /\bat\s+(\d{1,2})[:.](\d\d)\s*([ap])?/i.exec(text) ?? /\bat\s+(\d{1,2})()\s*([ap])\.?m\b/i.exec(text)
  let h = at ? Number(at[1]) : -1; const min = Number(at?.[2] || 0), half = at?.[3]?.toLowerCase()
  if (half === 'p' && h < 12) h += 12; else if (half === 'a' && h === 12) h = 0; else if (!half && h > 0 && h < 12 && part && part !== 'morning') h += 12
  return { days, time: at && h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : PARTS[part] ?? PARTS.morning }
}
