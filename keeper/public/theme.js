// Before anything is drawn: the colours, the size of the app and the phone's look, so that nothing jumps.
(() => {
  const el = document.documentElement, get = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  // dark until another is chosen; in the desktop app, what is chosen there, which it gives as the computer's (lib/look.js)
  const t = get('theme') ?? (window.wrenApp ? 'system' : 'dark')
  el.dataset.theme = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark'
  el.dataset.sz = /^(one|team|lab)$/.test(get('size') ?? '') ? get('size') : 'team'
  el.classList.toggle('m', innerWidth < 960)
})()
