// In the desktop app the page behaves as a program does, not as a page of the web (.desk in native.css has the looks of it):
// "select all" stays in the text one is in, a link never leaves the window by a key that is held, and a file that is let go
// where nothing takes it does nothing. In a browser all of this stays as people know it there.
const FIELD = 'input,textarea,select'
const chosen = () => { const s = getSelection(); return s && !s.isCollapsed ? s : null }
const el = (n) => (n?.nodeType === Node.TEXT_NODE ? n.parentElement : n)
const takes = (e) => getComputedStyle(e).userSelect !== 'none'
/** The whole of the text that something stands in, as far as it can be selected; null where nothing can be. */
function textAround(e) {
  if (!e?.isConnected || !takes(e)) return null
  while (e.parentElement && takes(e.parentElement)) e = e.parentElement
  return e
}

/** The text in what has the focus: a message that came to the front when it was pressed was drawn anew. */
function textIn(e) {
  if (!e || e === document.body || e.matches('.body')) return null
  return [...e.querySelectorAll('*')].find((x) => takes(x) && !takes(x.parentElement) && !x.matches(FIELD) && x.innerText.trim()) ?? null
}

export function initNative() {
  if (!window.wrenApp) return
  let last = null // what was pressed last: "select all" means the text there
  addEventListener('pointerdown', (e) => {
    last = e.target
    // a press beside the text lets go of it, also where nothing can be selected
    if (e.button === 0 && !takes(e.target) && !e.target.closest(`${FIELD},button,a,.cxm`) && !document.activeElement?.matches(FIELD)) chosen()?.removeAllRanges()
  }, true)
  // by its key or from the menu, "select all" begins at the body; a mouse begins at the text itself
  document.addEventListener('selectstart', (e) => {
    if (e.target !== document.body) return
    e.preventDefault()
    const text = textAround(el(chosen()?.anchorNode)) ?? textAround(last) ?? textIn(document.activeElement)
    if (text) getSelection().selectAllChildren(text)
  })
  const stays = (e) => {
    const a = e.target.closest?.('a[href]')
    if (!a || a.origin !== location.origin || !a.hash || a.pathname !== location.pathname) return
    if (e.type === 'auxclick' ? e.button !== 1 : !(e.metaKey || e.ctrlKey || e.shiftKey)) return
    e.preventDefault()
    if (e.type === 'click') location.hash = a.hash
  }
  document.addEventListener('click', stays)
  document.addEventListener('auxclick', stays)
  const nowhere = (e) => { if (e.defaultPrevented || e.target.closest?.(FIELD)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none' }
  addEventListener('dragover', nowhere)
  addEventListener('drop', nowhere)
}
