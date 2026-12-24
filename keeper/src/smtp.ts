import { Refused } from './formats.ts'
import { Unsure } from './tool-kit.ts'
import { Wire, type Server } from './wire.ts'

/** Hands one mail to a mail server. */

const clean = (s: string) => Buffer.from(s, 'latin1').toString('utf8').replace(/\p{C}+/gu, ' ').trim().slice(0, 200)
const b64 = (s: string) => Buffer.from(s).toString('base64')

/** Signs in and, with a mail, sends it. Whoever is refused stops it for all: nothing is sent to only some of them. */
export async function submit(s: Server, user: string, password: string, signal: AbortSignal, mail?: { from: string; to: string[]; data: Buffer }): Promise<void> {
  const wire = await Wire.open(s, signal, 1024 * 1024)
  const answer = async () => {
    const lines: string[] = []
    for (;;) {
      const l = await wire.line(), m = /^(\d{3})([ -]?)(.*)$/.exec(l)
      if (!m) throw new Refused(502, 'it answered in a form that cannot be read')
      lines.push(m[3]!)
      if (m[2] !== '-') return { code: Number(m[1]), lines, text: clean(`${m[1]} ${lines.join(' ')}`) }
    }
  }
  const say = (l: string) => { wire.write(`${l}\r\n`); return answer() }
  try {
    const hello = await answer()
    if (hello.code !== 220) throw new Refused(502, `the mail server does not want to talk: ${hello.text}`)
    const greet = async () => { const r = await say('EHLO [127.0.0.1]'); if (r.code !== 250) throw new Refused(502, `the mail server does not want to talk: ${r.text}`); return r.lines.map((l) => l.toUpperCase()) }
    let can = await greet()
    if (s.later) {
      if (!can.includes('STARTTLS')) throw new Refused(502, 'the mail server offers no encryption, so the password was not sent')
      const r = await say('STARTTLS')
      if (r.code !== 220) throw new Refused(502, `the mail server offers no encryption: ${r.text}`)
      await wire.encrypt(s.host)
      can = await greet()
    }
    const ways = can.find((l) => /^AUTH[ =]/.test(l)) ?? ''
    let r
    if (/\bLOGIN\b/.test(ways) && !/\bPLAIN\b/.test(ways)) {
      r = await say('AUTH LOGIN')
      if (r.code === 334) r = await say(b64(user))
      if (r.code === 334) r = await say(b64(password))
    } else r = await say(`AUTH PLAIN ${b64(`\0${user}\0${password}`)}`)
    if (r.code !== 235) throw new Refused(r.code >= 500 ? 401 : 502, `the server for sending does not accept the name or password: ${r.text}`)
    if (mail) {
      const from = await say(`MAIL FROM:<${mail.from}>`)
      if (from.code !== 250) throw new Refused(422, `the server does not send mail from ${mail.from}: ${from.text}`)
      for (const to of mail.to) { const t = await say(`RCPT TO:<${to}>`); if (t.code !== 250 && t.code !== 251) throw new Refused(422, `nothing was sent, because the server refused ${to}: ${t.text}`) }
      const d = await say('DATA')
      if (d.code !== 354) throw new Refused(422, `nothing was sent: ${d.text}`)
      const body = mail.data.toString('latin1').replace(/^\./gm, '..')
      wire.write(Buffer.from(`${body.replace(/(\r\n)?$/, '\r\n')}.\r\n`, 'latin1'))
      let done
      try { done = await answer() } catch { throw new Unsure(504, 'the server did not say whether it took the mail') }
      if (done.code !== 250) throw new Refused(422, `the server did not take the mail: ${done.text}`)
    }
    try { wire.write('QUIT\r\n') } catch { /* what mattered is done */ }
  } finally { wire.close() }
}
