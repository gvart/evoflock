// Connecting its mind to Claude from the browser: a guided subscription sign-in, or a pasted token or API key.
// Nothing needs running on the machine itself. A secret goes out once in a POST body and is never shown, kept or echoed back.
import { el, getJson, hrefFor, postJson, clock } from './util.js'

const KIND_WORDS = { subscription: 'your Claude subscription', 'api-key': 'an Anthropic API key' }
const LOGIN_TTL = 15 * 60_000

/** Draws the connection panel into root; onChange(status) runs after every new status. */
export function claudeBox(root, { onChange = () => {} } = {}) {
  const st = { status: null, replacing: false, busy: '', error: '', login: null }

  async function load() {
    try { st.status = await getJson('/api/claude') } catch { st.status = null }
    draw(); onChange(st.status)
  }
  async function call(path, body, busy) {
    st.busy = busy; st.error = ''; draw()
    const r = await postJson(path, body)
    st.busy = ''
    if (!r.ok && !r.state) { st.error = r.error ?? 'the observatory did not answer'; draw(); return null }
    return r
  }
  function setStatus(r) {
    st.status = { ...st.status, ...r }
    if (r.state === 'connected') { st.replacing = false; st.login = null }
    draw(); onChange(st.status)
  }

  function statusRow() {
    const s = st.status
    const box = el('div', `cl-status is-${s.state}`)
    const head = s.state === 'connected' ? `Connected to ${KIND_WORDS[s.kind] ?? 'Claude'}` : s.state === 'failed' ? `Claude didn’t answer${s.kind ? ` with ${KIND_WORDS[s.kind]}` : ''}` : 'Not connected to Claude yet'
    box.append(el('b', '', head))
    if (s.checkedAt) box.append(el('span', 'small', `checked ${clock(s.checkedAt)}`))
    if (s.state !== 'not-connected') {
      const row = el('div', 'row-actions')
      const check = el('button', 'btn btn-s', 'Check again'); check.type = 'button'
      check.addEventListener('click', async () => { const r = await call('/api/claude/check', {}, 'Checking with Claude… this can take up to 30 seconds.'); if (r) setStatus(r) })
      const replace = el('button', 'btn btn-s', 'Replace'); replace.type = 'button'
      replace.setAttribute('aria-expanded', String(st.replacing))
      replace.addEventListener('click', () => { st.replacing = !st.replacing; draw() })
      const off = el('button', 'btn btn-s btn-quiet', 'Disconnect'); off.type = 'button'
      off.addEventListener('click', async () => { const r = await call('/api/claude/disconnect', {}, 'Disconnecting…'); if (r) setStatus(r) })
      row.append(check, replace, off)
      box.append(row)
    }
    return box
  }

  function signIn() {
    const sec = el('section', 'cl-way')
    sec.append(el('h3', '', 'Sign in with your Claude subscription'))
    const l = st.login
    if (!l || Date.now() - l.at > LOGIN_TTL) {
      if (l) sec.append(el('p', 'small warn-t', 'That sign-in expired. Start again.'))
      sec.append(el('p', 'small t2', 'Opens Claude’s sign-in page. Sign in there and copy the code it gives you back here.'))
      const go = el('button', 'btn', 'Start sign-in'); go.type = 'button'
      go.addEventListener('click', async () => {
        const r = await call('/api/claude/login', {}, 'Asking Claude for a sign-in page… this can take up to 30 seconds.')
        if (!r) { st.error = `${st.error}. The guided sign-in can fail; pasting a token below is the dependable way.`; draw(); return }
        st.login = { id: r.loginId, url: r.url, at: Date.now() }
        draw()
      })
      sec.append(go)
      return sec
    }
    const a = el('a', 'cl-link', 'Open the Claude sign-in page ›')
    a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer'
    const form = el('form', 'cl-form')
    const lab = el('label', 'fld', 'Code from the sign-in page')
    const code = el('input'); code.type = 'password'; code.autocomplete = 'off'; code.spellcheck = false; code.required = true; code.id = `${root.id}-code`
    lab.append(code)
    const ok = el('button', 'btn btn-acc', 'Connect'); ok.type = 'submit'
    form.append(lab, ok)
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const v = code.value.trim(); code.value = ''
      if (!v) return
      const r = await call('/api/claude/login/code', { loginId: l.id, code: v }, 'Checking the code with Claude… this can take up to a minute and a half.')
      if (!r) { st.error = `${st.error}. Pasting a token below is the dependable way.`; draw(); return }
      if (r.state !== 'connected') st.error = 'Claude didn’t accept that sign-in. Start again, or paste a token below.'
      setStatus(r)
    })
    sec.append(el('p', 'small t2', '1. Open the page and sign in. 2. Paste the code it shows here.'), a, form)
    return sec
  }

  function paste() {
    const sec = el('section', 'cl-way is-sure')
    const h = el('h3', '', 'Paste a token ')
    h.append(el('span', 'cl-tag', 'dependable'))
    sec.append(h, el('p', 'small t2', 'Either a token from claude setup-token, made on any computer (it starts sk-ant-oat), or an Anthropic API key (it starts sk-ant-api).'))
    const form = el('form', 'cl-form')
    const lab = el('label', 'fld', 'Token or API key')
    const inp = el('input'); inp.type = 'password'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.required = true; inp.id = `${root.id}-secret`
    lab.append(inp)
    const ok = el('button', 'btn btn-acc', 'Connect'); ok.type = 'submit'
    form.append(lab, ok)
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const secret = inp.value.trim(); inp.value = ''
      if (!secret) return
      const kind = secret.startsWith('sk-ant-api') ? 'api-key' : 'subscription'
      const r = await call('/api/claude/token', { kind, secret }, 'Checking with Claude… this can take up to 30 seconds.')
      if (!r) return
      if (r.state !== 'connected') st.error = 'Claude didn’t accept it. Nothing was saved; the old connection is kept.'
      setStatus(r)
    })
    sec.append(form)
    return sec
  }

  function draw() {
    const out = [el('p', 'cl-home warn-t', '⚠ Do this on your home network.')]
    if (st.status) out.push(statusRow())
    if (st.status?.kind === 'api-key') {
      const all = el('a', '', 'Models'), why = el('p', 'say-box mo-tip')
      all.href = hrefFor('#/settings/models')
      why.append('Nothing here can hold this creature’s spending. Set a limit at Anthropic. For a creature on this computer you can have a limit here instead: make a new key at Anthropic, add it under ', all, ' as “Claude with an API key”, and give that model to the creature. Then delete the old key at Anthropic.')
      out.push(why)
    }
    const open = !st.status || st.status.state !== 'connected' || st.replacing
    if (open) out.push(el('div', 'cl-ways'))
    if (st.busy) out.push(el('p', 'cl-busy', st.busy))
    if (st.error) { const p = el('p', 'form-error', st.error); p.setAttribute('role', 'alert'); out.push(p) }
    root.replaceChildren(...out)
    if (open) root.querySelector('.cl-ways').append(signIn(), paste())
    for (const b of root.querySelectorAll('button, input')) if (st.busy) b.disabled = true
  }

  return { load, get status() { return st.status } }
}
