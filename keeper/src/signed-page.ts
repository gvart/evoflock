/** The page a browser ends on after a sign-in at another service. It may be another browser than the one that is logged in here, so it shows
 *  nothing of the house: only what was connected, or why not. Its look is in public/signed.css. */
const safe = (s: string) => s.replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`)
/** `what`: the service, by the name it has in the app; without one it was a plan for models. `why`: it did not work. */
export function signedPage(r: { what?: string } | { why: string }): string {
  const no = 'why' in r, title = no ? 'That did not work' : 'You are signed in'
  const lines = no ? [/[.!?]$/.test(r.why) ? r.why : `${r.why}.`, 'You can close this page and go back to Evoflock.'] : [r.what ? `Evoflock can reach ${r.what} now. Choose there which agents may use it.` : 'Evoflock can use your plan now.', 'You can close this page and go back to Evoflock.']
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#0C0F14"><title>${title}</title><link rel="icon" href="/icon.svg">${['fonts', 'tokens', 'signed'].map((f) => `<link rel="stylesheet" href="/${f}.css">`).join('')}</head>
<body class="sgn${no ? ' no' : ''}"><main><div class="sgi"><img src="/icon.svg" width="112" height="112" alt=""><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${no ? 'M12 5v9M12 19v.01' : 'M4.5 12.5l5 5 10-11'}"/></svg></div><h1>${title}</h1>${lines.map((l) => `<p>${safe(l)}</p>`).join('')}</main></body></html>`
}
