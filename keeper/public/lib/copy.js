import { say } from './ui.js'
/** Puts words on the clipboard. A page without https has no `navigator.clipboard`: there the old way does it. */
export async function copyText(text) {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(text)
    else {
      const from = document.activeElement, t = document.createElement('textarea')
      t.value = text; t.className = 'vh'; document.querySelector('.dlg')?.append(t) ?? document.body.append(t); t.select()
      const ok = document.execCommand('copy')
      t.remove(); from?.focus?.({ preventScroll: true })
      if (!ok) throw new Error()
    }
    say('Copied.')
  } catch { say('It could not be copied.', { bad: true }) }
}
