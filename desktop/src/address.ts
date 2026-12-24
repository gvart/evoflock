/** Where the observatory is, as an origin ("http://evoflock.local:8080"), from what a person types. */
export function originFrom(typed: string): string {
  const text = typed.trim()
  if (!text) throw new Error('Type the address of your observatory.')
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
  let url: URL
  try { url = new URL(scheme ? text : `http://${text}`) } catch { throw new Error('That is not an address.') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The address begins with http:// or https://.')
  if (url.username || url.password) throw new Error('Leave the password out of the address. The observatory asks for it.')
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

/** The place in the observatory that a link of the app leads to: evoflock://agents/@maker/agent, or with /v/3 at the end. Any site can
 *  have such a link, so nothing but the page of an agent is reached by one, and that page only asks. */
export function placeFromLink(link: string): string | null {
  const m = /^evoflock:\/\/agents\/@([a-z0-9-]{1,40})\/([a-z0-9-]{1,60})(?:\/v\/([1-9]\d{0,5}))?\/?$/i.exec(link.replace(/%40/i, '@'))
  return m ? `#/agent/@${m[1]}/${m[2]}${m[3] ? `/${m[3]}` : ''}` : null
}

/** Whether the observatory runs on this computer, so that its sleep is the creatures' sleep. */
export function onThisComputer(origin: string | null): boolean {
  if (origin === null) return false
  const host = new URL(origin).hostname
  return host === 'localhost' || host === '[::1]' || /^127(\.\d+){3}$/.test(host)
}
