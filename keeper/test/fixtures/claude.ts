import { type ClaudeDeps, type LoginProc } from '../../src/claude-auth.ts'

export const TOKEN = 'sk-ant-oat01-SENTINELtokenAAAAAAAAAAAAAAAAAAAA'
export const KEY = 'sk-ant-api03-SENTINELkeyBBBBBBBBBBBBBBBBBBBBBBB'

// what setup-token draws: an OSC 8 link around the URL, as captured from Claude Code 2.1
export const URL = 'https://claude.ai/oauth/authorize?code=true&client_id=abc&response_type=code&redirect_uri=https%3A%2F%2Fconsole.anthropic.com%2Foauth%2Fcode%2Fcallback&scope=user%3Ainference&code_challenge=xyz&code_challenge_method=S256&state=st'
export const SCREEN = `\x1b[?25lWelcome to Claude Code\r\n Browser didn't open? Use the url below to sign in\r\n\r\n\x1b]8;id=1qt;${URL}\x07${URL.slice(0, 60)}\r\n${URL.slice(60)}\x1b]8;;\x07\r\n\r\n Paste code here if prompted >`

export function fakeLogin(after: (code: string) => string): LoginProc & { got: string[] } {
  let out = SCREEN
  let dead = false
  const got: string[] = []
  return {
    got,
    output: () => out,
    write: (s) => { got.push(s); if (s === '\r') out += after(got.slice(0, -1).join('')) },
    kill: () => { dead = true },
    exited: () => dead,
  }
}

export function deps(over: Partial<ClaudeDeps> = {}) {
  let env = 'OTHER=1\n'
  let t = 1_000_000
  const tested: [string, string][] = []
  const d: ClaudeDeps & { env(): string; tested: typeof tested; tick(ms: number): void; works: boolean } = {
    works: true,
    readEnv: () => env,
    writeEnv: (c) => { env = c },
    test: async (kind, secret) => { tested.push([kind, secret]); return d.works },
    spawnLogin: () => fakeLogin(() => `\r\n Long-lived token created:\r\n${TOKEN}\r\nStore it somewhere safe.`),
    clock: () => t,
    waitMs: { url: 300, token: 300 },
    env: () => env,
    tested,
    tick: (ms) => { t += ms },
    ...over,
  }
  return d
}

/** What Claude Code prints for one question: `five` and `week` are the used parts of the plan. */
export const planSays = (text: string, five: number, week: number, now: number): string => [
  { type: 'system', subtype: 'init' },
  { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: five, resetsAt: Math.floor(now / 1000) + 3600 }, seven_day: { utilization: week, resetsAt: Math.floor(now / 1000) + 86_400 } } } },
  { type: 'result', subtype: 'success', is_error: false, api_error_status: null, result: text },
].map((l) => JSON.stringify(l)).join('\n')
export const planRefuses = (status: number, text: string): string => JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: status, result: text })
