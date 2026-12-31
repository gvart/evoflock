// Before anything is drawn: the colours, how many live here and the phone's look, so that nothing jumps.
(() => {
  const el = document.documentElement, get = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  // dark until another is chosen; in the desktop app, what is chosen there, which it gives as the computer's (lib/look.js)
  const t = get('theme') ?? (window.wrenApp ? 'system' : 'dark')
  el.dataset.theme = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark'
  el.dataset.sz = /^(one|team|lab)$/.test(get('size') ?? '') ? get('size') : 'team'
  el.classList.toggle('m', innerWidth < 960)
  // the app's window on a Mac: no title bar, its buttons stand in the page (the end of shell.css)
  el.classList.toggle('mac', !!window.wrenApp?.mac)
  // in the app the page behaves as a program does (native.css, lib/native.js)
  el.classList.toggle('desk', !!window.wrenApp)
  // the look an extension gave the app (lib/own-look.js keeps it here): only colours and short lengths, and not in a window that was opened without extensions
  try {
    if (location.hash === '#/plain') sessionStorage.setItem('plain', '1')
    const look = sessionStorage.getItem('plain') === '1' ? null : JSON.parse(get('own-look') ?? 'null')?.[el.dataset.theme]
    for (const k of Object.keys(look ?? {})) if (/^[a-z0-9-]{1,12}$/.test(k) && /^(#[0-9a-fA-F]{6}|\d{1,2}px)$/.test(look[k])) el.style.setProperty('--' + k, look[k])
  } catch { /* nothing kept, or not as it should be: the app's own look */ }
})()
