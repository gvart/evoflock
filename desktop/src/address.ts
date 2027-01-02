/** Where the observatory is, as an origin ("http://evoflock.local:8080"), from what a person types. */
export function originFrom(typed: string): string {
  const text = typed.trim()
  if (!text) throw new Error('Type the address of your Evoflock.')
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
  let url: URL
  try { url = new URL(scheme ? text : `http://${text}`) } catch { throw new Error('That is not an address.') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The address begins with http:// or https://.')
  if (url.username || url.password) throw new Error('Leave the password out of the address. Evoflock asks for it.')
  // the observatory's own port, when none was typed
  if (!scheme && !url.port && !/:80(?:\/|$)/.test(text)) url.port = '8080'
  return url.origin
}

export const sameOrigin = (url: string, origin: string | null): boolean => {
  try { return origin !== null && new URL(url).origin === origin } catch { return false }
}

/** An address that may be handed to the person's own browser or mail program; anything else is not opened at all. */
export function forBrowser(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.href : null
  } catch { return null }
}

/** The place in the observatory that a link of the app leads to: evoflock://agents/@maker/agent, or with /v/3 at the end, and
 *  evoflock://mix/@maker/agent/@maker/agent, and evoflock://version/@maker/agent for a new version of it. Any site can have such a
 *  link, so nothing but these three pages is reached by one, and they only ask. */
export function placeFromLink(link: string): string | null {
  const plain = link.replace(/%40/gi, '@'), two = /^evoflock:\/\/mix\/@([a-z0-9-]{1,40})\/([a-z0-9-]{1,60})\/@([a-z0-9-]{1,40})\/([a-z0-9-]{1,60})\/?$/i.exec(plain)
  if (two) return `#/pair/@${two[1]}/${two[2]}/@${two[3]}/${two[4]}`
  const next = /^evoflock:\/\/version\/@([a-z0-9-]{1,40})\/([a-z0-9-]{1,60})\/?$/i.exec(plain)
  if (next) return `#/version/new/@${next[1]}/${next[2]}`
  const m = /^evoflock:\/\/agents\/@([a-z0-9-]{1,40})\/([a-z0-9-]{1,60})(?:\/v\/([1-9]\d{0,5}))?\/?$/i.exec(plain)
  return m ? `#/agent/@${m[1]}/${m[2]}${m[3] ? `/${m[3]}` : ''}` : null
}

/** Who such a place is about, as a person reads it: "@ada-l/juniper", or two of them. */
export const whoIn = (place: string): string[] => place.match(/@[a-z0-9-]+\/[a-z0-9-]+/gi) ?? []

/** Whether the observatory runs on this computer, so that its sleep is the creatures' sleep. */
export function onThisComputer(origin: string | null): boolean {
  if (origin === null) return false
  const host = new URL(origin).hostname
  return host === 'localhost' || host === '[::1]' || /^127(\.\d+){3}$/.test(host)
}
