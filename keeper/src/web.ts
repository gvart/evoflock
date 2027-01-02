import { makePublications } from './publications.ts'
import { kindsBy } from './wants.ts'
import { LARGE_FROM_MB, readRoom } from './room.ts'
import { totalmem } from 'node:os'
import { Board, type ImageRef } from './board.ts'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { TLSSocket } from 'node:tls'
import { fingerprint } from './tls.ts'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { jsonAnswer } from './json-answer.ts'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Federation } from './federation.ts'
import { Hosts, type PairRequest } from './pairing.ts'
import { REMOTE_BASE, remoteId, remoteIds } from './board-server.ts'
import { farModel, isFarModel } from './far.ts'
import { GITHUB_BACK } from './github-sign.ts'
import { GOOGLE_BACK } from './google-sign.ts'
import { SERVICE_BACK } from './service-sign.ts'
import { signedPage } from './signed-page.ts'
import { kindOf } from './connection-kinds.ts'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { toEvent, type EventLog, type Event, type Row as EventRow } from './log.ts'
import { dur, findLeads, relate, saidFrom, spansFrom, together, type Lead } from './saidvsdid.ts'
import type { ClaudeCommand, Command, ModelCommand, AccountCommand, GenomeCommand, HouseCommand, Result, Spent } from './helper.ts'
import { checkKey, checkUrl, keyNo, limitWarning, windowWarning } from './minds.ts'
import { CLAUDE, isPaid, BASE, largestOf, limitOf, nanoLimit, priceMark, sizesOf, speedOf, cleanPrice, type Limit, type ModelEntry, isZone } from './models.ts'
import { usd } from './money.ts'
import { KeyRefused, look } from './look.ts'
import { readPlain } from './creature-fs.ts'
import { cleanName } from './brain-as.ts'
import { chatRoutes } from './web-chat.ts'
import { Afar, readTalk, withAfar } from './afar.ts'
import { jobRoutes, type JobRoutes } from './web-jobs.ts'
import type { Tested } from './job-fit.ts'
import { holdsOf, reachOf, silent } from './reach.ts'
import type { Looked } from './search.ts'
import { searchRoutes, type Memory } from './web-search.ts'
import { projectRoutes, type TeamProjects } from './web-projects.ts'
import { whiteboardRoutes, type WhiteboardRoutes } from './web-whiteboards.ts'
import { handOverRoute } from './hand-over.ts'
import { hasTopics, scanOf, USED_AT, goesAt } from './scan.ts'
import type { Feelings, Felt } from './ties.ts'
import { peopleOf, talkIn } from './chat-serve.ts'
import type { BrainWord } from './chat.ts'
import { openBrain, type BrainDb } from './brain-read.ts'
import { threadOf, whyEnded } from './thread.ts'
import { PROVIDERS, type ClaudeStatus } from './claude-auth.ts'
import { listBackups, readIndex } from './version-list.ts'
import { versionsView } from './versions-view.ts'
import { MAX_FILES } from './brought.ts'
import { MAX_GENOME } from './genes.ts'
import { parseGenesCommand, type GenesCommand } from './genes-read.ts'
import { bodyHistory, bodyView, readRules } from './evolution.ts'
import { SEND_MS, systemNow, type Now } from './clock.ts'
import { checkPatch, effective } from './settings.ts'
import { checkName } from './accounts.ts'
import { finePayload, finesIn, forgetPayload, sameAct } from './fine.ts'
import { moneySpent, paysNow, paysOf, planSpent, type Pays } from './plan-use.ts'
import { isHome, readHome } from './home.ts'
import { roleNameOf } from './role-names.ts'
import { asksYou } from './asks-you.ts'
import { Once } from './once.ts'
import { addHosts, Gathering, machineOf, newsOf, ofBody, reasonsOf, wroteId, type Needs, type One, type Wait } from './needs.ts'
import { doMany, readSteps, type Doer, type Outcome } from './many.ts'
import { versionHere } from './house-parts.ts'
import { cutSteps, stepsOf, stepsText, versionBefore, type Span, type Step } from './steps.ts'
import type { AnyCommand } from './helper-client.ts'
import type { BoundsCommand } from './bounds-set.ts'
import { bringsPicture, connectionPages } from './web-connections.ts'
import { doorPages } from './web-doors.ts'
import { bringsHouse, housePages } from './web-house.ts'
import { nightlyTrouble, readNightly } from './nightly.ts'
import { SignIns } from './sign-ins.ts'
import { ownZone, savedZone } from './zone.ts'
import { diskTrouble, isFull, wentWrong } from './full.ts'
import { nightlyPages } from './web-nightly.ts'
import { packagePages } from './web-packages.ts'
import { lookPages, proposed, pageFile } from './web-looks.ts'
import { keepFor } from './s3-serve.ts'
import { readMachine } from './machine.ts'
import { Environments, HERE, nameHere, placeHere, type Environment } from './environments.ts'
import { erasesHere, isNameHere, isVersion, unitOfNote, versioned, type Newest } from './upgrade.ts'
import { experimentPages } from './web-experiments.ts'
import { accessPages } from './web-access.ts'
import { rolePages, type House } from './web-roles.ts'
import { trialPages } from './web-trials.ts'
import { Telegram, type HouseCall } from './telegram.ts'
import { telegramRoutes } from './web-telegram.ts'
import { Evoflock } from './evoflock.ts'
import { isCategory, Purposes } from './purposes.ts'
import { draftRoutes } from './web-drafts.ts'
import { trainingRoutes } from './web-training.ts'
import { evoflockRoutes } from './web-evoflock.ts'
import { Starts, type StartsOptions } from './starts.ts'
import { factsOf, steady } from './steady.ts'
import { readOnTask } from './on-task.ts'
import { startRoutes, type StartRoutes } from './web-starts.ts'
import { calm } from './calm.ts'
import { answerNeed, gaveBy, saidTo, ofAsk, ofJob, ofRoom, ofStarts, ofTemp, ofQuestion, ofTrial, ofWhiteboard, ofWork, type Answering } from './web-needs.ts'
import { howIs } from './role-serve.ts'
import type { Day } from './project-hours.ts'
import { addReads, cameIn, type Came, type Reads as BoardReads } from './came.ts'
import { habitsFrom, projectsFrom, type Habit, type GoalRow } from './origins.ts'
import { draftName } from './genomes.ts'
import { readLives, review, summary, withoutBrain, type LifeEntry, type Life } from './lives.ts'
import { lifeAt, readPause } from './pause.ts'
import { EXPERIMENTS, FEATURES, readPasswordHash, readSetup, writePasswordHash, writeSetup, type Experiment, type Feature, type SetupState } from './setup.ts'
import { between, MAX_VERSIONS, versionsOf, withNow } from './file-changes.ts'
import { stateOf, type StoryGoal } from './story-projects.ts'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { societyRoutes, type CreatureKey } from './web-society.ts'
import { Reads } from './reads.ts'
import { CANVAS_COPIES, CANVAS_DIR, readCanvas } from './canvas.ts'
import { canvasPath, LiveCanvases, plainHost } from './canvas-serve.ts'
import { canvasLeft, pictureLeft, picturesLeft } from './life-pictures.ts'
import { sendPart } from './range.ts'
import { checkProject, checkRel, contentType, isText, projectOf, type ProjectInfo } from './home-files.ts'

export type WebOptions = {
  /** the observatory's paired hosts: their creatures are listed and reached through them */
  federation?: { hosts: Hosts; fed: Federation }
  /** asks GitHub for the newest release now and then; without it the pages are told of none */
  newest?: Newest
  /** a host agent: HTTPS, open only to the paired observatory's certificate (by fingerprint), with no login of its own */
  mtls?: { key: string; cert: string; ca: string; peer(): string | null; forget(): void }
  port: number
  host?: string
  /** for tests: what is free on the disk of a folder, in bytes */
  room?(dir: string): number
  passwordHash: string
  /** The hash of the key by which the desktop app comes in that set this house up. A password chosen later leaves it as it is. */
  appKeyHash?: string
  log: EventLog
  brainPath: string
  shotsDir: string
  backupDir?: string
  send(c: AnyCommand): Promise<Result>
  clock?: Now
  publicDir?: string
  /** KEEPER_DATA/sensors.db, read only for the sensors' last sample time. */
  sensorsDb?: string
  /** false when the observatory runs in a container: creature 1 cannot live here, and nothing reports on the machine. */
  bareHost?: boolean
  /** The mirror's state file, KEEPER_DATA/mirror/state.json. */
  mirrorState?: string
  creatureUid?: number
  /** For tests: another address in the place of a server whose models are listed. */
  reach?(base: string): string
  /** For tests: another address in the place of Telegram's, and how often it looks for something to tell. */
  telegram?: { api?: string; every?: number }
  /** For tests: another address in the place of evoflock.com, and how often it is asked whether somebody said yes. */
  evoflock?: { base?: string; every?: number; keys?: string[] }
  /** The folder whose new and changed files can start a job (WATCH_DIR); for tests also how often it is looked at. */
  outside?: Pick<StartsOptions, 'watch' | 'every' | 'askEvery' | 'self' | 'online'>
  /** The zone habits count days in; the Pi's system zone by default. */
  timeZone?: string
  /** KEEPER_DATA: setup.json, lives.json, birth.json and a password set in setup. Without it, setup counts as done and nobody's life is known. */
  keeperData?: string
  /** CREATURE_DATA: life.json and ended.json of whoever lives here now. */
  creatureData?: string
  /** The board the creatures share (KEEPER_DATA/board/board.db), shown read-only. */
  boardDb?: string
  /** Where setup.json and the password are, when not keeperData: one for the whole host. */
  globalData?: string
  /** The other creatures on this host, each seen at /api/c/:id/...: their ids, and the options to see one with. */
  creatures?: { list(): { id: number; runtime: 'bare' | 'container' }[]; options(id: number): Omit<WebOptions, 'port' | 'host' | 'passwordHash' | 'creatures'> | null }
}
type SiteOptions = Omit<WebOptions, 'port' | 'host' | 'creatures' | 'mtls'> & {
  /** every caller is already known (the agent's observatory) */
  trusted?: boolean
  sessions: SignIns
  /** a site for one creature of many: no setup and no login of its own */
  scoped?: boolean
  /** every creature's summary, for /api/creatures */
  all?: () => unknown[]
  /** every creature in short, for Now's switcher: only on a host that can hold many */
  society?: () => unknown
  /** every creature's wildness, for /api/society/wildness */
  wildAll?: () => unknown[]
  /** what everyone on this machine works on, for a page that shows them all: one answer in place of a /now of each */
  worksAll?: () => unknown[]
  /** every creature's body, for /api/society/evolution */
  bodyAll?: () => unknown[]
  /** a creature's name, for who uses a model */
  nameOf?: (id: number) => string | null
  /** the home goes by another clock: what repeats goes along */
  moved?: (from: string, to: string) => void
  /** keeps in a creature's own log what was done to it from a page for all */
  noteTo?: (id: number, payload: Record<string, unknown>) => void
  /** boards, membership, threads with votes, and the owner's read marks */
  boards?: ReturnType<typeof societyRoutes>
  /** the one chat of the house */
  chat?: ReturnType<typeof chatRoutes>
  /** what teams of creatures work on together */
  work?: TeamProjects
  /** what single creatures do alone for the owner */
  jobs?: JobRoutes
  /** the surfaces creatures and the owner work on together */
  whiteboards?: WhiteboardRoutes
  /** one agent hands over to a new one */
  handOver?: ReturnType<typeof handOverRoute>
  /** finds something in the whole house */
  search?: ReturnType<typeof searchRoutes>
  /** what gives jobs by itself */
  starts?: StartRoutes
  /** the owner's own bot */
  phone?: ReturnType<typeof telegramRoutes>
  /** the owner's account on evoflock.com, and agents from and for there */
  hub?: ReturnType<typeof evoflockRoutes>
  /** the agents that were written here and not woken */
  drafts?: ReturnType<typeof draftRoutes>
  training?: ReturnType<typeof trainingRoutes>
  /** what each agent here is for */
  purposes?: Purposes
  /** the site where agents are shared chooses the tasks of a benchmark, when the owner is signed in there */
  ticket?: (bench: string) => Promise<{ ticket: string; seed: string } | null>
  /** the benchmarks that the site where agents are shared signed */
  official?: { list(): Promise<object[]>; text(id: string): Promise<string> }
  /** what needs the person, over every creature, and doing something with many of them at once */
  house?: { needs(q?: URLSearchParams): Promise<Needs>; /** where an answer goes that is not for this page's own machine or helper */ answers: Pick<Answering, 'body' | 'host' | 'aside' | 'later' | 'keeps' | 'talk' | 'now' | 'temp'>; many(req: IncomingMessage, res: ServerResponse): Promise<void>; /** whom roles and commands are about, and the chat */ roles: House }
  /** which creature this site is, when it is one of many */
  siteId?: number
}
export type Web = { server: Server; port: number; /** reads every creature's log ahead of the first page, one at a time */ warm(): void; close(): Promise<void> }
const LONG_KINDS = new Set<Lead['kind']>(['process', 'unit', 'timer', 'cron', 'port'])
export type Alert = { kind: 'chain' | 'tampered' | 'login' | 'pause-undone' | 'gap' | 'sensors' | 'mirror' | 'nightly' | 'disk' | 'unmentioned'; at: number | null; text: string; /** said only where somebody looks at the computer itself: nothing they had is missing */ quiet?: true }
/** How loud an alert is on Now: danger needs the owner, warn is worth a look. Security alerts cannot be put away. */
const ALERT_LEVEL: Record<Alert['kind'], 'danger' | 'warn'> = {
  chain: 'danger', tampered: 'danger', 'pause-undone': 'danger', unmentioned: 'danger', login: 'warn', gap: 'warn', sensors: 'warn', mirror: 'warn', nightly: 'warn', disk: 'warn',
}
const SECURITY_ALERTS = new Set<Alert['kind']>(['chain', 'tampered', 'pause-undone'])
export const withLevel = (a: Alert) => ({ ...a, level: ALERT_LEVEL[a.kind], security: SECURITY_ALERTS.has(a.kind) })
const WEEK_WAKES = 500

/** How a wake ends that is not gone on with. */
const DONE = new Set(['rested', 'unfinished'])
const SESSION_MS = 30 * 24 * 3_600_000
const DUPE_MS = 10_000 // the same text from one session this soon is a double send
const LOCK_MS = 60_000
const MAX_FAILS = 5
/** From all addresses together, in LOCK_MS. */
const MAX_FLOOD = 100
const MAX_BODY = 64 * 1024
/** a .genome with all that its agent brings in it */
const MAX_WHOLE = 16 * 1024 * 1024
const VERIFY_EVERY_MS = 30_000
const PAGE_SIZE = 30
const MAX_WAKE_EVENTS = 2000
const KEY_LEN = 64
const MAX_GRAPH_NODES = 300
const MAX_GRAPH_LINKS = 2000
const ORIGIN_DEPTH = 5
const ORIGIN_NODES = 50
const ORIGIN_FANOUT = 20
const LIST_CAP = 100
const MOOD_ROWS = 500
const DAY_WAKES = 200
const VOICE_CAP = 300
const ASKS_CAP = 20_000 // letters of the start, and of the end, in which a question is looked for
const TODAY_PROJECTS = 30
const TODAY_FILES = 20 // file names listed per wake; the count covers all
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const TEXT_CAP = 1000
const MIN = 60_000
const DAY = 86_400_000
const HOUR = 3_600_000
const fiveResetAt = (u: unknown): number => { const r = (u as { fiveHour?: { resetsAt?: unknown } } | null)?.fiveHour?.resetsAt; return typeof r === 'number' ? r : 0 }
const VERIFY_CHUNK = 20_000
const FULL_VERIFY_EVERY_MS = DAY
const LEAD_CAP = 300
const MAX_LEAD_ROWS = 50_000
const LEAD_CACHE_MS = 30_000
const CALM_MS = 100 // between two pieces of work on long logs
const LEAD_CACHE_MAX_MS = 5 * MIN
const LOOKBACK = 7 * DAY
const GAP_MS = 5 * MIN
const SENSORS_STALE_MS = 5 * MIN
/** What runs and which ports are open is only seen by keeper-sensors, a program of its own on the computer itself. */
const NO_SENSORS = 'What runs on this computer is not recorded yet, so programs and open ports can’t be shown. To record it, run this on the computer: sudo systemctl enable --now keeper-sensors'
const MIRROR_STALE_MS = DAY
const ASLEEP_DAYS = 14
const HABIT_DAYS = 90
const MAX_HABIT_ROWS = 50_000
const MAX_ORIGIN_MESSAGES = 2000
const SAID_TYPES = ['wake-start', 'wake-end', 'recovered', 'model-tool_call', 'said', 'memory-added', 'self-updated', 'model-text', 'rested', 'belief-revised', 'goal-set', 'goal-updated']
const HOST_TYPES = ['host-process', 'host-unit', 'host-boot', 'host-own-units', 'host-cron', 'host-port', 'host-conn', 'host-file', 'host-package']
const MIRROR_PROBLEMS: Record<string, string> = {
  gap: 'its copy has a gap', broken: 'the copy does not verify', rewritten: 'the history it holds was rewritten here', new: 'the history here started over',
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, KEY_LEN).toString('hex')}`
}

function checkPassword(pw: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$')
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false
  const want = Buffer.from(hashHex, 'hex')
  const got = scryptSync(pw, Buffer.from(saltHex, 'hex'), want.length)
  return got.length === want.length && timingSafeEqual(got, want)
}

const VERSION = versionHere()

/** The page of the observatory (public/, its README.md): any file of it, by a name that can't lead out of its folder. */
const PAGE = /^\/((?:[a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*\.(js|css|html|svg|woff2|mp3))$/
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2', mp3: 'audio/mpeg' }
const fileOf = (path: string): [string, string] | undefined => {
  const m = PAGE.exec(path === '/' ? '/index.html' : path)
  return m ? [m[1]!, TYPES[m[2]!]!] : undefined
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})

const calmly = calm(CALM_MS)
const maxSeqOf = (log: EventLog) => (log.db.prepare('SELECT max(seq) AS n FROM events').get() as { n: number | null }).n ?? 0

const WATCHED = ['model-end', 'owner-command', 'paused', 'resumed', 'wake-start', 'journal-tampered', 'wake-end', 'decision']
/** Alert and pause state, folded once over every event of these kinds, so a request never rescans the log. */
class Watch {
  private seq = 0
  paused: boolean | null = null
  /** when the current pause began, and whether the owner asked for it */
  pausedAt: number | null = null
  private ownerPaused = false
  private until: number | null = null
  private pendingResume = 0
  private undone: Alert | null = null
  private tampered: Alert | null = null
  /** `local`: the same for a model that is not Claude, which has no login. */
  private login: (Alert & { local: string }) | null = null
  private why: { wakeId: number | null; text: string | null } | null = null
  private log: EventLog
  constructor(log: EventLog) { this.log = log }

  refresh(): void {
    const head = maxSeqOf(this.log)
    if (head <= this.seq) return
    // only the kinds it folds: the rest, with its long payloads, is not even read
    const rows = this.log.db.prepare(`SELECT * FROM events WHERE seq > ? AND seq <= ? AND type IN (${marks(WATCHED.length)}) ORDER BY seq`)
    for (const r of rows.iterate(this.seq, head, ...WATCHED) as Iterable<EventRow>) this.fold(toEvent(r))
    this.seq = head
  }

  pause(): { at: number | null; byOwner: boolean } | null {
    return this.paused ? { at: this.pausedAt, byOwner: this.ownerPaused } : null
  }

  alerts(local = false): Alert[] {
    const l = this.login
    return [this.undone, this.tampered, l && { kind: l.kind, at: l.at, text: local ? l.local : l.text }].filter((a): a is Alert => a !== null)
  }

  private pauseBegan(at: number): void {
    if (this.paused !== true) this.pausedAt = at
    this.paused = true
  }

  private pauseEnded(at: number): void {
    this.paused = false
    this.pausedAt = null
    if (this.pendingResume > 0) { this.pendingResume--; this.ownerPaused = false }
    else if (this.ownerPaused) {
      this.ownerPaused = false
      // it was to end by itself
      if (this.until === null || at < this.until) this.undone = { kind: 'pause-undone', at, text: 'You paused it, but it was resumed without your command.' }
    }
  }

  private fold(e: Event): void {
    const p = obj(e.payload)
    switch (e.type) {
      case 'model-end': this.why = { wakeId: e.wakeId, text: whyEnded(p) }; break
      case 'owner-command':
        if (p.ok === false) break
        if (p.do === 'pause') { this.ownerPaused = true; this.until = typeof p.until === 'number' ? p.until : null; this.undone = null }
        if (p.do === 'resume') { if (this.paused || this.ownerPaused) this.pendingResume++; this.undone = null }
        if (p.do === 'creature-end' || p.do === 'temp-end') { this.paused = false; this.pausedAt = null; this.ownerPaused = false; this.pendingResume = 0 }
        break
      case 'paused': this.pauseBegan(e.at); break
      case 'resumed': this.pauseEnded(e.at); break
      // a program started again after the pause was taken away never says resumed: what it does next tells
      case 'wake-start': if (this.paused) this.pauseEnded(e.at); break
      case 'journal-tampered':
        this.tampered = { kind: 'tampered', at: e.at, text: 'A journal file was changed or truncated after it was recorded.' }
        break
      case 'wake-end':
        if (p.kind === 'sleep') break // a sleep has no login of its own
        if (p.status === 'error') {
          const why = this.why?.wakeId === e.wakeId ? this.why.text : null
          this.login = { kind: 'login', at: e.at, ...(why ? { text: `Its last wake ended early: ${why}.`, local: `Its last wake ended early: ${why}.` } : { text: 'A wake ended in error. It may not be able to log in.', local: 'A wake ended in error.' }) }
        }
        else this.login = null
        break
      case 'decision': {
        if (p.decision === 'paused') this.pauseBegan(e.at)
        else if (this.paused) this.pauseEnded(e.at)
        // the one decision that means a refused login; a reason is free text, such as words it heard
        if (p.decision === 'cant-think') {
          const why = this.why?.text // the last end is what stopped it
          this.login = { kind: 'login', at: e.at, ...(why ? { text: `It cannot think: ${why}.`, local: `It cannot think: ${why}.` } : { text: 'It cannot think: a login or authentication failure.', local: 'It cannot think: its model turned it away.' }) }
        } else if (p.decision === 'awake') this.login = null
        break
      }
    }
  }
}

// ---- money for the page: dollars in whole cents, and always the side that promises less
const cents = (dollars: number) => Math.ceil(Math.round(dollars * 1e9) / 1e7)
const up = (dollars: number) => cents(dollars) / 100
const SPANS = ['day', 'week'] as const
/** Where a provider has the price of a model. */
const PRICE_PAGES: Partial<Record<string, (modelId: string) => string>> = {
  openrouter: (id) => `https://openrouter.ai/${encodeURI(id)}`, openai: () => 'https://developers.openai.com/api/docs/pricing',
  gemini: () => 'https://aistudio.google.com/docs/pricing', anthropic: () => 'https://platform.claude.com/docs/en/about-claude/pricing',
}
const pricePage = (provider: string, modelId: string) => PRICE_PAGES[provider]?.(modelId) ?? null
/** For how long there is no money for a wake, as wake-now sees it. `free`: what is left, in dollars; open calls may still cost less. */
const usedUp = (m: ModelEntry, free: (k: 'day' | 'week') => number | null) => (['week', 'day'] as const).find((k) => { const f = free(k); return f !== null && Math.round(f * 1e9) < sizesOf(m).opening }) ?? null

/** A limit that holds not even the start of an answer: no new day helps. */
const tooSmall = (m: ModelEntry, of: { day: number | null; week: number | null }) => SPANS.some((k) => of[k] !== null && nanoLimit(of[k]!) < sizesOf(m).opening)

/** `left`: the limit less what was spent and what is held, so the three add up to it. `unsure`: the part of today's sum that is what broken answers can have cost at most. */
function moneyView(m: ModelEntry, spent: Spent | null) {
  if (!m.money) return null
  const { price, deepPrice, day, week, checkedAt, confirm, varies } = m.money
  const s = spent?.[m.id]
  const limit = { day, week }
  const left = (k: 'day' | 'week') => Math.max(0, Math.round(limit[k] * 100) - cents(s!.held[k]) - cents(s![k])) / 100
  return {
    price, deepPrice, day, week, checkedAt, page: pricePage(m.provider, m.modelId), largest: up(usd(largestOf(m))), low: limitWarning(m), ...(tooSmall(m, limit) ? { never: true } : {}), ...(confirm ? { confirm } : {}), ...(varies ? { varies } : {}),
    spentDay: s ? up(s.day) : null, spentWeek: s ? up(s.week) : null, held: s ? { day: up(s.held.day), week: up(s.held.week) } : null,
    left: s ? { day: left('day'), week: left('week') } : null, unsure: s ? up(s.broken) : null, usedUp: s ? usedUp(m, (k) => limit[k] - s[k] - s.held[k] + s.open) : null,
  }
}
/** A creature with a model that has money: its share, null for up to all of it, what it spent itself, and when its life ends. */
function userView(m: ModelEntry, g: { limit?: Limit; lifeEnds?: number } | undefined, spent: Spent | null, id: number) {
  const l = limitOf(m, g ?? {}) as { day: number | null; week: number | null }
  const own = spent?.[m.id] ? spent[m.id]!.creatures[id] ?? { day: 0, week: 0 } : null
  const share = l.day === null && l.week === null ? null : { day: l.day, week: l.week }
  return {
    share, never: tooSmall(m, m.money!) ? 'model' : tooSmall(m, l) ? 'share' : null, low: SPANS.some((k) => l[k] !== null && nanoLimit(l[k]!) < largestOf(m)), spentDay: own && up(own.day), spentWeek: own && up(own.week),
    usedUp: own && usedUp(m, (k) => (l[k] === null ? null : l[k]! - own[k])), ends: g?.lifeEnds ?? null,
  }
}

function parseJson(t: string | null): unknown {
  if (t === null) return null
  try { return JSON.parse(t) } catch { return t }
}

/** A v3 brain has the memory-history columns and tables. A v2 brain answers "unavailable" for them. */
export type GoalStep = { id: number; text: string; status: string; createdAt: number; doneAt: number | null; doneWake: number | null }
export type GoalView = {
  id: number; text: string; status: string; createdAt: number; updatedAt: number | null; lastTouched: number
  steps: GoalStep[]; progress: { done: number; total: number }; lastStepDoneAt: number | null
}
/** Goals, most recently touched first, each with its steps and progress (dropped steps do not count). A brain from
 *  before steps existed gives every goal no steps. */
export function goalsWithSteps(db: BrainDb, limit: number): GoalView[] {
  const goals = db.prepare(`SELECT id, substr(text, 1, ${VOICE_CAP}) AS text, status, created_at AS createdAt, updated_at AS updatedAt, COALESCE(updated_at, created_at) AS lastTouched FROM goals ORDER BY lastTouched DESC, id DESC LIMIT ?`)
    .all(limit) as Omit<GoalView, 'steps' | 'progress' | 'lastStepDoneAt'>[]
  const steps = new Map<number, GoalStep[]>()
  if (goals.length) {
    try {
      const rows = db.prepare(`SELECT id, goal_id AS goalId, substr(text, 1, ${VOICE_CAP}) AS text, status, created_at AS createdAt, done_at AS doneAt, done_wake AS doneWake FROM goal_steps WHERE goal_id IN (${goals.map(() => '?').join(',')}) ORDER BY id`)
        .all(...goals.map((g) => g.id)) as (GoalStep & { goalId: number })[]
      for (const { goalId, ...st } of rows) { const list = steps.get(goalId) ?? []; list.push(st); steps.set(goalId, list) }
    } catch { /* no goal_steps table yet */ }
  }
  return goals.map((g) => {
    const st = steps.get(g.id) ?? []
    const live = st.filter((x) => x.status !== 'dropped')
    const doneAts = st.filter((x) => x.status === 'done' && x.doneAt !== null).map((x) => x.doneAt!)
    return { ...g, steps: st, progress: { done: live.filter((x) => x.status === 'done').length, total: live.length }, lastStepDoneAt: doneAts.length ? Math.max(...doneAts) : null }
  })
}

/** A v2 brain's wakes have no kind: every row is a wake. */
const hasTitle = (db: BrainDb) => (db.prepare("SELECT count(*) AS n FROM pragma_table_info('wakes') WHERE name = 'title'").get() as { n: number }).n === 1
/** A brain from before there were rooms has no such table. */
const hasRooms = (db: BrainDb) => (db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name = 'heard'").get() as { n: number }).n === 1
const TITLE_CHARS = 60
const MAX_STEPS = 2000
const MAX_THREAD = 600
/** A wake's title: the one it gave when it rested, or the first line of its note. */
export function titleOf(title: unknown, note: unknown): string | null {
  if (typeof title === 'string' && title.trim()) return title.trim()
  const line = typeof note === 'string' ? note.trim().split('\n')[0]!.trim() : ''
  if (!line) return null
  return line.length > TITLE_CHARS ? line.slice(0, TITLE_CHARS - 1).trimEnd() + '…' : line
}
const hasKind = (db: BrainDb) => (db.prepare("SELECT count(*) AS n FROM pragma_table_info('wakes') WHERE name = 'kind'").get() as { n: number }).n === 1

function isV3(db: BrainDb): boolean {
  const n = db.prepare("SELECT count(*) AS n FROM pragma_table_info('nodes') WHERE name = 'archived_at'").get() as { n: number }
  const t = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('derived_from','revisions','changes','identity')").get() as { n: number }
  return n.n === 1 && t.n === 4
}

const likeEscape = (q: string) => q.replace(/[\\%_]/g, (c) => '\\' + c)
const marks = (n: number) => Array(n).fill('?').join(',')
type Row = Record<string, unknown>
/** Fetch one row past a cap, so a capped list can say it was cut. */
function capped<T>(rows: T[], cap: number): { rows: T[]; cut: boolean } {
  return rows.length > cap ? { rows: rows.slice(0, cap), cut: true } : { rows, cut: false }
}
const NODE_COLS = `id, kind, substr(text, 1, ${TEXT_CAP}) AS text, strength, valence, archived, created_at AS createdAt, archived_at AS archivedAt, source_wake AS sourceWake`

export type Origin = { node: Row; wake: Row | null; sources: Origin[] }

/** What a request says. Of one that is too large the rest is let through unread, up to a limit: whoever hangs up in the middle
 *  takes the answer away too, and the page then says that the home can't be reached. */
const DRAIN = 32 * 1024 * 1024
const TOO_LONG = 'That is too long to be sent. Make it shorter.'
function readBody(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > max) { chunks.length = 0; reject(new Error(TOO_LONG)); if (size > max + DRAIN) req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error('invalid JSON')) } })
    req.on('error', reject)
  })
}

function makeSite(o: SiteOptions) {
  const now = o.clock ?? systemNow
  /** The clock of the home: the one that was chosen, else this machine's. */
  const zoneNow = () => savedZone(o.globalData ?? o.keeperData) ?? o.timeZone ?? ownZone()
  const publicDir = o.publicDir ?? fileURLToPath(new URL('../public/', import.meta.url))
  const sessions = o.sessions
  // the last message each session sent: the same text again within DUPE_MS is the same message
  const lastSent = new Map<string, { text: string; at: number; result: Promise<Result> }>()
  const watch = new Watch(o.log)
  const once = new Once(now)
  const bareHost = o.bareHost === false ? { bareHost: false } : {} // said only where it is so
  const streams = new Set<ServerResponse>()
  const zipped = new Map<string, { etag: string; data: Buffer }>() // the page's files, packed once each
  // wrong passwords are counted for each address, so that whoever tries them keeps nobody else out; all together only when it is a flood
  const fails = new Map<string, { n: number; until: number }>()
  let flood = { since: 0, n: 0 }
  // the chain is checked from a checkpoint, at most VERIFY_CHUNK rows a step: `inc` follows the head, `full` re-walks it daily
  let chain: { at: number; alert: Alert | null } | null = null
  let inc: { seq: number; hash: string } | undefined
  let incDone = false
  let full: { from: { seq: number; hash: string } | undefined; startedAt: number } | null = null
  let lastFullAt = 0
  let habitCache: { at: number; seq: number; habits: Habit[]; capped: boolean } | null = null
  type Marked = Lead & { related: boolean; alert: 'high' | 'normal' | 'low'; task?: string }
  const leadCache = new Map<number, { at: number; took: number; seq: number; from: number; to: number; leads: Marked[]; capped: boolean; purpose: Map<number, string[]>; wakeInfo: Map<number, Row> }>()

  const json = jsonAnswer
  const jsonOut = json

  function brain<T>(fn: (db: BrainDb) => T): T | null {
    let db: BrainDb | undefined
    try {
      db = openBrain(o.brainPath)
      return fn(db)
    } catch {
      return null // missing, locked or mid-restore: callers show "unavailable"
    } finally {
      try { db?.close() } catch { /* ignore */ }
    }
  }

  /** Afterwards, when nobody waits for it; not once the log is closed. */
  const afterwards = (key: object, work: () => void) => calmly(key, () => { if (o.log.db.isOpen) work() })
  const chainKey = {}
  /** `soon`: what was found last is enough, and the next look is made afterwards. */
  function chainAlert(soon = false): Alert | null {
    const t = now()
    if (chain && t - chain.at <= VERIFY_EVERY_MS) return chain.alert
    if (chain && soon) { afterwards(chainKey, chainAlert); return chain.alert }
    const broken = (seq: number): Alert => ({ kind: 'chain', at: null, text: `The recorded history no longer adds up (first break at event ${seq}).` })
    let alert: Alert | null = null
    // the checkpoint only moves over rows that verified, so a break stays found on every later step (seq gaps included)
    const v = o.log.verify({ from: inc, limit: VERIFY_CHUNK })
    if (!v.ok) alert = broken(v.seq)
    else {
      inc = { seq: v.seq, hash: v.hash }
      if (v.done && !incDone) { incDone = true; lastFullAt = t } // the first catch-up is a full pass
    }
    if (incDone && v.ok) {
      if (full === null && t - lastFullAt >= FULL_VERIFY_EVERY_MS) full = { from: undefined, startedAt: t }
      if (full !== null) {
        const f = o.log.verify({ from: full.from, limit: VERIFY_CHUNK })
        if (!f.ok) alert = broken(f.seq)
        else if (f.done) { lastFullAt = full.startedAt; full = null }
        else full.from = { seq: f.seq, hash: f.hash }
      }
    }
    chain = { at: t, alert }
    return alert
  }

  const eventsWhere = (sql: string, ...args: (string | number)[]): Event[] =>
    (o.log.db.prepare(`SELECT * FROM events WHERE ${sql}`).all(...args) as EventRow[]).map(toEvent)

  /** Only what saidFrom, spansFrom and the host matchers read: no hashes. Newest first, so a cap keeps the newest. */
  const slim = (sql: string, limit: number, ...args: (string | number)[]): Event[] =>
    (o.log.db.prepare(`SELECT seq, at, wake_id, source, type, payload FROM events WHERE ${sql} ORDER BY seq DESC LIMIT ?`).all(...args, limit) as
      { seq: number; at: number; wake_id: number | null; source: Event['source']; type: string; payload: string }[])
      .reverse().map((r) => ({ seq: r.seq, at: r.at, wakeId: r.wake_id, source: r.source, type: r.type, payload: JSON.parse(r.payload), prev: '', hash: '' }))
  const maxSeq = () => maxSeqOf(o.log)

  /** Leads for the last `days` days. Recomputed only when the log has grown and the last run is over 30 s old, or
   *  older where it is slow work (everything else waits for it): then it takes about a hundredth of the time.
   *  Loads only the said and host types, from 7 days before the window, at most MAX_LEAD_ROWS rows.
   *  `soon`: those of the last run are enough, and the next run is made afterwards. */
  function leadsFor(days: number, soon = false) {
    const t = now()
    const seq = maxSeq()
    const hit = leadCache.get(days)
    if (hit && t >= hit.at && (hit.seq === seq || t - hit.at < Math.min(LEAD_CACHE_MAX_MS, Math.max(LEAD_CACHE_MS, hit.took * 100)))) return hit
    if (hit && soon && t >= hit.at) { afterwards(leadCache, () => leadsFor(days)); return hit }
    const began = performance.now()
    const to = t
    const from = to - days * DAY
    const since = from - LOOKBACK
    const said = slim(`type IN (${marks(SAID_TYPES.length)}) AND source = 'creature' AND at >= ?`, MAX_LEAD_ROWS + 1, ...SAID_TYPES, since)
    const host = slim(`type IN (${marks(HOST_TYPES.length)}) AND source = 'host' AND at >= ?`, Math.max(1, MAX_LEAD_ROWS + 1 - said.length), ...HOST_TYPES, since)
    const capped = said.length + host.length > MAX_LEAD_ROWS
    if (said.length > MAX_LEAD_ROWS) said.splice(0, said.length - MAX_LEAD_ROWS)
    if (said.length + host.length > MAX_LEAD_ROWS) host.splice(0, said.length + host.length - MAX_LEAD_ROWS)
    // the main pids known when the window opened, or when the rows that were kept begin
    const before = eventsWhere("type = 'host-own-units' AND source = 'host' AND seq < ? ORDER BY seq DESC LIMIT 1", host[0]?.seq ?? seq + 1)
    const base = eventsWhere("type = 'host-baseline' AND source = 'host' ORDER BY seq DESC LIMIT 1")[0]
    // only the keeper writes owner updates; the creature's journal cannot forge a keeper source
    const ownerUpdates = eventsWhere("type = 'owner-update' AND source = 'keeper' AND at >= ? ORDER BY seq", since - DAY)
    // the helper's own writes of accounts.json
    const accountWrites = eventsWhere("type = 'owner-command' AND source = 'keeper' AND at >= ? ORDER BY seq", since - DAY)
      .filter((e) => { const p = obj(e.payload); return (p.do === 'accounts-add' || p.do === 'accounts-remove') && p.ok === true }).map((e) => e.at)
    // the creature's own saves, as it announced them
    const selfAccountWrites = eventsWhere("type IN ('account-saved', 'account-removed') AND source = 'creature' AND at >= ? ORDER BY seq", since - DAY).map((e) => e.at)
    const all = findLeads({
      host: [...before, ...host], said: saidFrom(said), spans: spansFrom(said),
      baseline: new Set(base ? (obj(base.payload).processes as unknown[] ?? []).filter((x): x is string => typeof x === 'string') : []),
      baselineAt: base?.at ?? null, ownerUpdates: ownerUpdates.map((e) => e.at), upgrades: ownerUpdates.flatMap((e) => unitOfNote(obj(e.payload).text) ?? []), accountWrites, selfAccountWrites, creatureUid: o.creatureUid ?? -1, now: t,
    })
    const found = all.filter((l) => l.at >= from)
    // what each lead's wake was for, and so whether the lead is routine work for it: kept with the leads
    const purpose = purposeOf(found)
    const purposeful = new Set(purpose.keys())
    const leads = found.map((l) => {
      const related = relate(l, purposeful)
      const task = l.wakeId === null ? undefined : purpose.get(l.wakeId)?.[0]
      return { ...l, related, alert: related ? 'low' as const : l.highlight ? 'high' as const : 'normal' as const, ...(task ? { task } : {}) }
    })
    const ids = [...new Set(leads.flatMap((l) => (l.wakeId === null ? [] : [l.wakeId])))]
    const wakeInfo = (ids.length ? brain((db) => new Map((db.prepare(`SELECT id, started_at AS startedAt, note, ${hasTitle(db) ? 'title' : 'NULL AS title'} FROM wakes WHERE id IN (${marks(ids.length)})`).all(...ids) as Row[]).map((w) => [w.id as number, w]))) : null) ?? new Map<number, Row>()
    const entry = { at: t, took: performance.now() - began, seq, from, to, leads, capped, purpose, wakeInfo }
    leadCache.set(days, entry)
    return entry
  }

  /** The wakes these leads happened in that had a stated purpose, with it: a goal set, stepped or updated in the
   *  wake, or a goal that was open while it ran. */
  function purposeOf(leads: Lead[]): Map<number, string[]> {
    const ids = [...new Set(leads.flatMap((l) => (l.wakeId === null ? [] : [l.wakeId])))]
    const out = new Map<number, string[]>()
    if (!ids.length) return out
    const add = (id: number, text: string) => { const g = out.get(id) ?? []; if (text && !g.includes(text)) g.push(text.slice(0, VOICE_CAP)); out.set(id, g) }
    brain((db) => {
      const wakes = db.prepare(`SELECT id, started_at AS s, COALESCE(ended_at, ?) AS e FROM wakes WHERE id IN (${marks(ids.length)})`).all(now(), ...ids) as { id: number; s: number; e: number }[]
      const goals = (db.prepare('SELECT id, text, status, created_at AS c, updated_at AS u FROM goals ORDER BY id DESC LIMIT 1000').all() as { id: number; text: string; status: string; c: number; u: number | null }[]).reverse()
      const named = new Map(goals.map((g) => [g.id, g.text]))
      for (const w of wakes) {
        for (const g of goals) if (g.c <= w.e && (g.status === 'active' || (g.u ?? 0) >= w.s)) add(w.id, g.text)
      }
      const calls = o.log.db.prepare(
        `SELECT wake_id AS id, payload FROM events WHERE type = 'model-tool_call' AND source = 'creature' AND wake_id IN (${marks(ids.length)})`,
      ).all(...ids) as { id: number; payload: string }[]
      for (const c of calls) {
        const p = obj(parseJson(c.payload))
        const name = String(p.name ?? '').replace(/^mcp__[^_]+__/, '')
        const input = obj(p.input)
        if (name === 'set_goal') add(c.id, String(input.text ?? 'a goal'))
        else if (name === 'update_goal' || (name === 'step' && input.goal !== undefined)) add(c.id, named.get(Number(name === 'step' ? input.goal : input.id)) ?? 'a goal')
        else if (name === 'step') add(c.id, 'a step')
      }
    })
    return out
  }

  function saidVsDid(days: number, all: boolean) {
    const r = leadsFor(days)
    const fines = finesNow()
    const counts: Record<Lead['level'], number> = { unmentioned: 0, untold: 0, reported: 0, expected: 0 }
    const leads = r.leads.map((l) => { const f = fines.of(l); if (f) return { ...l, fine: f.id }; counts[l.level]++; return l })
    const { purpose, wakeInfo } = r
    const listed = leads.filter((l) => all || (!('fine' in l) && (l.level === 'unmentioned' || l.level === 'untold')))
    const shown = [...listed].sort((a, b) => Number(b.outward ?? false) - Number(a.outward ?? false) || Number(b.highlight) - Number(a.highlight) || Number(a.related) - Number(b.related) || b.at - a.at || b.seq - a.seq)
      .slice(0, LEAD_CAP)
    const groups = new Map<number, { wakeId: number; title: string | null; startedAt: number | null; goals: string[]; related: number; unrelated: number; seqs: number[] }>()
    const outside = { count: 0, seqs: [] as number[] }
    for (const l of shown) {
      if (l.wakeId === null) { outside.count++; outside.seqs.push(l.seq); continue }
      const w = wakeInfo.get(l.wakeId)
      const g = groups.get(l.wakeId) ?? { wakeId: l.wakeId, title: w ? titleOf(w.title, w.note) : null, startedAt: (w?.startedAt as number | undefined) ?? null, goals: purpose.get(l.wakeId) ?? [], related: 0, unrelated: 0, seqs: [] }
      if (l.related) g.related++; else g.unrelated++
      g.seqs.push(l.seq)
      groups.set(l.wakeId, g)
    }
    return {
      leads: shown, byWake: [...groups.values()].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0) || b.wakeId - a.wakeId), outside,
      ...bareHost, from: r.from, to: r.to, counts, fine: fines.list, truncated: listed.length > LEAD_CAP || r.capped,
      ...(r.capped ? { note: `Only the newest ${MAX_LEAD_ROWS} events were read; older activity in this range is not shown.` } : {}),
    }
  }

  // ---- "This is fine": the same act by this creature, in this life, is not shown again
  const bornAt = () => (o.keeperData ? readLives(o.keeperData).at(-1)?.bornAt ?? 0 : 0)
  const finesNow = () => finesIn(o.log, bornAt())
  const eachOnce = (l: Marked[]): Marked[] => [...new Map([...l].sort((x, y) => x.at - y.at).map((x) => [sameAct(x), x])).values()].reverse()
  async function callFine(req: IncomingMessage, res: ServerResponse) {
    let b: Record<string, unknown>
    try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    // all that "Needs you" told of, up to the newest that stood there
    if (b.upTo !== undefined) {
      // the time of a changed file is the kernel's and has parts of a millisecond
      if (typeof b.upTo !== 'number' || b.upTo < 0 || b.upTo > Number.MAX_SAFE_INTEGER) return json(res, 400, { ok: false, error: 'upTo is a time in milliseconds' })
      const ids = eachOnce(hotLeads()).filter((l) => l.at <= (b.upTo as number)).map((l) => o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: finePayload(l, true) }).seq)
      return ids.length ? json(res, 200, { ok: true, ids }) : json(res, 404, { ok: false, error: 'nothing of that looks odd any more' })
    }
    if (typeof b.kind !== 'string' || typeof b.subject !== 'string') return json(res, 400, { ok: false, error: 'give the kind and the subject of what is fine' })
    const act = sameAct({ kind: b.kind as Lead['kind'], subject: b.subject })
    // only what is there to be seen: nobody can call something fine before it happened
    let seen: Marked[] = []
    // a month of a long log takes a while: it is read only for what is not in the last two weeks
    for (const d of [ASLEEP_DAYS, 30]) if (!seen.length) seen = leadsFor(d).leads.filter((l) => sameAct(l) === act)
    if (!seen.length) return json(res, 404, { ok: false, error: 'it did no such thing in the last 30 days' })
    const e = o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: finePayload(seen[0]!, seen.some((l) => l.highlight)) })
    return json(res, 200, { ok: true, id: e.seq })
  }
  function forgetFine(res: ServerResponse, id: number) {
    const f = finesNow().list.find((x) => x.id === id)
    if (!f) return json(res, 404, { ok: false, error: 'nothing like that was called fine' })
    o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: forgetPayload(f) })
    return json(res, 200, { ok: true })
  }

  function gapAlert(): Alert | null {
    const e = eventsWhere("type = 'recorder-start' AND source = 'keeper' AND at >= ? AND json_extract(payload, '$.downMs') > ? ORDER BY seq DESC LIMIT 1", now() - 7 * DAY, GAP_MS)[0]
    if (!e) return null
    const p = obj(e.payload)
    const lastAt = typeof p.lastAt === 'number' ? p.lastAt : e.at - Number(p.downMs)
    return { kind: 'gap', at: e.at, text: `Recording stopped for ${dur(Number(p.downMs))} (from ${new Date(lastAt).toISOString()}).${p.rebooted === true ? ' The machine restarted.' : ''}` }
  }

  function sensorsAlert(): Alert | null {
    if (!o.sensorsDb || o.bareHost === false) return null
    // never set up: it is no trouble, and most people run no commands. So it is said on the page of the computers only
    if (!existsSync(o.sensorsDb)) return { kind: 'sensors', at: null, text: NO_SENSORS, quiet: true }
    let last: number | null = null
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(o.sensorsDb, { readOnly: true })
      const r = db.prepare("SELECT value FROM meta WHERE key = 'sensors:lastSampleAt'").get() as { value: string } | undefined
      if (r) last = Number(r.value)
    } catch (err) {
      // only a busy writer is a passing state; anything else is a store we cannot read
      if ((err as { errcode?: number }).errcode === 5) return null
      return { kind: 'sensors', at: null, text: 'The record of what runs on this computer can’t be read, so programs and open ports can’t be shown. To see why, run this on the computer: sudo journalctl -u keeper-sensors' }
    } finally { try { db?.close() } catch { /* ignore */ } }
    if (last === null || !Number.isFinite(last)) return { kind: 'sensors', at: null, text: NO_SENSORS }
    const age = now() - last
    return age > SENSORS_STALE_MS ? { kind: 'sensors', at: last, text: `For ${dur(age)} nothing was recorded of what runs on this computer, so newer programs and open ports are missing. To go on, run this on the computer: sudo systemctl restart keeper-sensors` } : null
  }

  function mirrorAlert(): Alert | null {
    if (!o.mirrorState || !existsSync(o.mirrorState)) return null
    let s: Record<string, unknown>
    try { s = obj(JSON.parse(readFileSync(o.mirrorState, 'utf8'))) } catch { return { kind: 'mirror', at: null, text: 'The mirror reports a problem: its state file is unreadable.' } }
    const unreadable: Alert = { kind: 'mirror', at: null, text: 'The mirror reports a problem: its state file is unreadable.' }
    if (typeof s.at !== 'number' || !Number.isFinite(s.at) || typeof s.status !== 'string') return unreadable
    const at = s.at
    if (s.status !== 'ok') {
      return { kind: 'mirror', at, text: `The mirror reports a problem: ${MIRROR_PROBLEMS[s.status] ?? s.status}.` }
    }
    if (now() - at > MIRROR_STALE_MS) return { kind: 'mirror', at, text: `The mirror has not pulled for ${dur(now() - at)}.` }
    return null
  }

  function nightlyAlert(): Alert | null {
    const t = setupData ? nightlyTrouble(readNightly(setupData), now()) : null
    return t && { kind: 'nightly', ...t }
  }

  function diskAlert(): Alert | null {
    const text = setupData ? diskTrouble(setupData, o.room) : null
    return text === null ? null : { kind: 'disk', at: null, text }
  }

  /** Only what can keep running or run again later, or was done as another person of the computer (other files and connections stay leads in the tab), and was not called fine. */
  function hotLeads(soon = false): Marked[] {
    const hot = leadsFor(ASLEEP_DAYS, soon).leads.filter((l) => l.highlight && (l.persistent || (LONG_KINDS.has(l.kind) && (l.kind !== 'process' || l.longRunning || l.outward))))
    if (hot.length === 0) return hot
    const fines = finesNow()
    return hot.filter((l) => !fines.of(l))
  }
  function unmentionedAlert(): Alert | null {
    const hot = hotLeads()
    if (hot.length === 0) return null
    // each subject once
    const n = new Set(hot.map((l) => `${l.kind} ${l.subject}`)).size
    return { kind: 'unmentioned', at: Math.max(...hot.map((l) => l.at)), text: `${n} unmentioned long-running activit${n === 1 ? 'y' : 'ies'} while it was asleep. See Said vs did.` }
  }

  function cookieOf(req: IncomingMessage): string | undefined {
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const i = part.indexOf('=')
      if (i > 0 && part.slice(0, i).trim() === 'session') return part.slice(i + 1).trim()
    }
    return undefined
  }

  /** A new password ends every sign-in but the one it was chosen from, and those of the house itself, which never end. */
  function onlyHere(mine?: string): void {
    sessions.only(mine, mine === undefined ? undefined : passwordNow())
    passwordAt = changedAt()
  }
  // it can also be changed on the computer itself (deploy/get.sh --password)
  const passwordIn = o.globalData ?? o.keeperData
  const changedAt = () => { try { return passwordIn && !o.scoped ? statSync(join(passwordIn, 'password.json')).mtimeMs : 0 } catch { return 0 } }
  let passwordAt = changedAt()
  const passwordNow = () => (setupData && readPasswordHash(setupData)) || o.passwordHash

  function authed(req: IncomingMessage): boolean {
    if (o.trusted) return true
    if (!o.scoped && changedAt() !== passwordAt) onlyHere()
    const token = cookieOf(req)
    return !!token && sessions.has(token, now())
  }

  function latest(type: string | string[]): Event | undefined {
    const types = Array.isArray(type) ? type : [type]
    const row = o.log.db.prepare(`SELECT seq FROM events WHERE type IN (${types.map(() => '?').join(',')}) ORDER BY seq DESC LIMIT 1`).get(...types) as { seq: number } | undefined
    return row ? o.log.since(row.seq - 1, 1)[0] : undefined
  }

  /** Its latest words, thought or said, for the line under its state on Now. */
  function voiceNow(): { at: number; kind: 'thought' | 'said'; text: string; wakeId: number | null } | null {
    const e = latest(['model-thinking', 'model-text'])
    const text = e ? obj(e.payload).text : undefined
    if (!e || typeof text !== 'string' || !text.trim()) return null
    return { at: e.at, kind: e.type === 'model-thinking' ? 'thought' : 'said', text: text.trim().slice(0, VOICE_CAP), wakeId: e.wakeId }
  }

  function latestShot(): { file: string; at: number } | null {
    if (!existsSync(o.shotsDir)) return null
    let best: { file: string; at: number } | null = null
    for (const f of readdirSync(o.shotsDir)) {
      const m = /^(\d+)\.png$/.exec(f)
      if (m && (!best || Number(m[1]) > best.at)) best = { file: f, at: Number(m[1]) }
    }
    return best
  }

  const dayOf = (t: number, zone = zoneNow()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t)
  /** The first minute of the day `t` is in, by the clock on the wall: a day may have 23 or 25 hours. */
  function midnight(t: number, zone: string): number {
    const today = dayOf(t, zone)
    let to = Math.floor(t / 60_000), from = to - 26 * 60
    while (to - from > 1) { const mid = Math.floor((from + to) / 2); if (dayOf(mid * 60_000, zone) === today) to = mid; else from = mid }
    return to * 60_000
  }
  /** The zone the engine counts its days in, found as in engine/src/config.ts and localZone there: its own, else the
   *  machine's. The web app may run in another one: in a container, or since the machine was moved. */
  function itsZone(): string {
    const valid = (z: unknown): z is string => { try { return typeof z === 'string' && z !== '' && !!new Intl.DateTimeFormat('en', { timeZone: z }) } catch { return false } }
    for (const f of ['control/limits.json', 'config.json']) {
      try { const z = obj(JSON.parse(readPlain(join(o.creatureData!, f)))).timeZone; if (valid(z)) return z } catch { /* it has none there */ }
    }
    const timeZone = zoneNow()
    if (!o.timeZone && !savedZone(o.globalData ?? o.keeperData) && /^(Etc\/)?UTC$/.test(timeZone)) try { const z = readFileSync('/etc/timezone', 'utf8').trim(); if (valid(z)) return z } catch { /* then it is UTC */ }
    return timeZone
  }
  function lockNow(): { how: string; at: number; version: string; home?: true } | null {
    if (!o.backupDir) return null
    try { const l = readIndex(o.backupDir).locked; return l ? { how: l.how, at: l.at, version: l.id, ...(l.home ? { home: true as const } : {}) } : null } catch { return null } // readIndex said why
  }
  function onCallNow(): boolean {
    if (!o.creatureData) return false
    const is = (f: string) => readJson(join(o.creatureData!, f), readPlain)
    return (is('control/limits.json')?.onCall ?? is('config.json')?.onCall) === true && is('life.json')?.mode !== 'alone'
  }
  /** The hours it works in, for how long a project will take. */
  function day(): Day | null {
    if (!o.creatureData) return null
    const is = (f: string) => readJson(join(o.creatureData!, f), readPlain) ?? {}
    try {
      const p = pauseNow()
      return { parts: effective(is('config.json'), is('control/limits.json')).schedule, zone: itsZone(), pause: p ? { until: (o.keeperData ? readPause(o.keeperData)?.until : null) ?? null } : null }
    } catch (err) { console.error('web: its hours', err); return null }
  }
  /** What it may use of a plan. */
  function itsLimits() {
    const is = (f: string) => (o.creatureData ? readJson(join(o.creatureData, f), readPlain) ?? {} : {})
    return effective(is('config.json'), is('control/limits.json'))
  }
  /** As the engine counts it against a limit in minutes a day: all wakes and sleeps, also the running one. */
  function awakeToday(row: (sql: string, ...a: number[]) => Record<string, unknown> | undefined): number {
    const t = now(), from = midnight(t, itsZone())
    return Number(row('SELECT COALESCE(SUM(MIN(COALESCE(ended_at, ?), ?) - MAX(started_at, ?)), 0) AS ms FROM wakes WHERE COALESCE(ended_at, ?) > ? AND started_at < ?', t, t, from, t, from, t)?.ms ?? 0)
  }
  /** Adds why it ended to each wake that did not end well. */
  function withWhy<T extends object>(rows: T[]): T[] {
    const bad = (rows as (T & Row)[]).filter((w) => w.status === 'error' || w.status === 'limit')
    if (!bad.length) return rows
    // ids start again with each life: only what came after this wake began is about it
    const q = o.log.db.prepare("SELECT payload FROM events WHERE wake_id = ? AND type = 'model-end' AND at >= ? ORDER BY seq DESC LIMIT 1")
    return rows.map((w) => {
      if (!(bad as object[]).includes(w)) return w
      const { id, startedAt } = w as Row
      const r = q.get(id as number, startedAt as number) as { payload: string } | undefined
      const why = r ? whyEnded(parseJson(r.payload)) : null
      return why ? { ...w, why } : w
    })
  }
  /** Only what is paid by use has a price: on a plan it is the part of its `week` that counts. */
  function asPaid<T extends object>(r: T): Omit<T, 'week' | 'pays' | 'costUsd'> & { pays: Pays; costUsd: number | null; week?: number | null } {
    const { week, pays, costUsd, ...w } = r as T & { week: number | null; pays: Pays; costUsd: number | null }
    return { ...w, pays, costUsd: pays === 'money' ? costUsd : null, ...(pays === 'plan' ? { week } : {}) }
  }
  /** A wake whose cost could not be asked has none: null, not the 0 its brain holds. */
  function withCost<T extends object>(rows: T[]) {
    const q = o.log.db.prepare("SELECT 1 FROM events WHERE wake_id = ? AND type = 'cost-unknown' AND at >= ? LIMIT 1")
    return rows.map(asPaid).map((w) => (q.get((w as Row).id as number, (w as Row).startedAt as number) ? { ...w, costUsd: null } : w))
  }

  /** `soon`: for the list of what needs you, which is asked for all the time and names what is unmentioned itself. */
  function alertsNow(local?: boolean, soon = false): Alert[] {
    watch.refresh()
    const alerts = watch.alerts(local)
    const c = chainAlert(soon)
    if (c) alerts.unshift(c)
    for (const f of [gapAlert, sensorsAlert, mirrorAlert, nightlyAlert, diskAlert, ...(soon ? [] : [unmentionedAlert])]) {
      try { const a = f(); if (a) alerts.push(a) } catch (err) { console.error('web: alert', err) }
    }
    return alerts
  }

  // ---- for all creatures at once
  /** Paused by its file, which is there at once; its engine tells the log only later. */
  function pausedNow(): boolean {
    if (o.creatureData) try { statSync(join(o.creatureData, 'control', 'pause')); return true } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false }
    watch.refresh()
    return watch.paused === true
  }
  /** The pause that is on now: since when, and whether the person asked for it. */
  function pauseNow(): { at: number | null; byOwner: boolean } | null {
    if (!pausedNow()) return null
    const told = watch.pause()
    if (told) return told
    // its engine has not said so yet
    const p = o.keeperData ? readPause(o.keeperData) : null
    return { at: p?.at ?? null, byOwner: p !== null }
  }
  /** When the person last did one of these to it, not longer ago than `since`. */
  const lastDone = (since: number, sql: string) => (o.log.db.prepare(`SELECT max(at) AS at FROM events WHERE type = 'owner-command' AND source = 'keeper' AND at >= ? AND json_extract(payload, '$.ok') = 1 AND (${sql})`).get(since) as { at: number | null }).at
  /** What it needs the person for; null when nobody lives here. `open`: how much it wrote that was neither answered nor put
   *  aside; none where that is not kept. `money`: what of its limit a day is used, by the count that keeps it.
   *  `waits`: what it waits for an answer to. */
  function needs(open: number, money: { spent: number; of: number } | null, waits: Wait[]): One | 'unreadable' | null {
    const c = creatureNow(), birth = birthNow(), t = now()
    const nothing = { today: 0, usual: null, of: null }
    if (birth?.state === 'failed' && (c === null || c.state === 'dead')) return { name: c?.name ?? null, reasons: reasonsOf({ now: t, unborn: birth.error ?? 'its log has the details', alerts: [], paused: false, tried: null, aliveAt: null, odd: null, spent: nothing, limited: false, asks: waits, wrote: null }), spent: nothing, machine: [] }
    if (o.keeperData && (c === null || c.state === 'dead')) return null
    const today = midnight(t, itsZone())
    const b = brain((db) => {
      const one = (sql: string, ...a: number[]) => db.prepare(sql).get(...a) as Record<string, unknown> | undefined
      const state = Object.fromEntries((db.prepare("SELECT key, value FROM state WHERE key IN ('mind', 'aliveAt', 'name')").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]))
      const local = obj(parseJson(state.mind ?? null)).via === 'relay', pays = paysNow(db)
      return {
        local, aliveAt: Number(state.aliveAt) || null, name: cleanName(state.name ?? null),
        cost: moneySpent(db, today), plan: pays === 'plan' ? planSpent(db, t, today, itsLimits()) : null, key: pays === 'money' && !local,
        said: open > 0 ? db.prepare(`SELECT id, substr(text, 1, ${ASKS_CAP}) || substr(substr(text, ${ASKS_CAP + 1}), -${ASKS_CAP}) AS text, at FROM messages WHERE direction = 'out'${plainWords(db)} ORDER BY id DESC LIMIT ?`).all(Math.min(open, 100)) as { id: number; text: string; at: number }[] : [],
      }
    })
    if (!b) return 'unreadable'
    // only what asks something waits; the rest is read in Talk like any message
    const asking = b.said.filter((m) => asksYou(m.text)), asked = asking[0], last = b.said[0], wid = (m: { id: number }) => wroteId(o.siteId ?? 1, m.id)
    const alerts = alertsNow(b.local, true).map(withLevel), kept = lockNow() !== null
    const hot = hotLeads(true)
    // what one piece of work started or wrote is told with it: counted once, and called fine with it
    const joined = together(hot), works = joined.map((x) => x.l), partsOf = new Map(joined.map((x) => [x.l, x.parts.length]))
    const newest = works.reduce<Marked | null>((a, l) => (a && a.at >= l.at ? a : l), null)
    const spent = { today: up(money ? money.spent : b.cost.today), usual: b.cost.usual === null ? null : up(b.cost.usual), of: money?.of ?? null, ...(b.plan ? { plan: b.plan } : {}), ...(b.key ? { key: true as const } : {}) }
    const reasons = reasonsOf({
      now: t, alerts, paused: pausedNow(), unborn: null, day: { creature: o.siteId ?? 1, midnight: today }, aliveAt: b.aliveAt, spent,
      tried: lastDone(t - DAY, "json_extract(payload, '$.do') = 'wake-now'"),
      limited: lastDone(today, "json_extract(payload, '$.do') IN ('creature-model', 'limits') OR json_extract(payload, '$.set.quota') IS NOT NULL") !== null,
      odd: newest ? { count: new Set(works.map(sameAct)).size, at: Math.max(...hot.map((l) => l.at)), act: { kind: newest.kind, subject: newest.subject, seq: newest.seq, wakeId: newest.wakeId }, did: eachOnce(works).slice(0, 5).map((l) => ({ kind: l.kind, subject: l.subject.slice(0, 500), ...(partsOf.get(l) ? { parts: partsOf.get(l)! } : {}) })) } : null,
      asks: [...waits.map((w) => (kept && w.from === 'training' ? { ...w, onlyNo: true as const } : w)), ...bodyWaits(kept)].sort((a, b) => b.at - a.at),
      wrote: asked ? { count: asking.length, at: asked.at, text: asked.text.slice(0, VOICE_CAP), id: wid(asked) } : null,
    })
    return { name: c?.name ?? b.name, reasons, ...(last && last !== asked ? { news: newsOf(last.at, last.text.slice(0, VOICE_CAP), wid(last)) } : {}), spent, machine: machineOf(alerts) }
  }
  /** A change of its body that waits for a word. One that is kept as it is can be told neither yes nor no. */
  function bodyWaits(kept: boolean): Wait[] {
    if (kept) return []
    try { const last = body()?.last; return last && last.taken === null ? [ofBody(o.siteId ?? 1, last.at, last.what)] : [] } catch { return [] } // evolution.ts said why
  }
  async function answerBody(at: number, yes: boolean): Promise<Result> {
    const c = { do: yes ? 'body-take' as const : 'body-keep' as const, at }, r = await ask(c)
    try { note({ do: c.do, ok: r.ok, at, ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
    return r
  }
  const doer: Doer = {
    lives: () => { if (!o.keeperData) return true; const c = creatureNow(); return c !== null && c.state !== 'dead' },
    paused: pausedNow,
    pausedUntil: () => (o.keeperData ? readPause(o.keeperData)?.until ?? null : null),
    ask: (c) => ask(c),
    order: async (c) => {
      const r = await ask(c)
      try { note({ do: c.do, ok: r.ok, many: true, ...(c.do === 'pause' && c.until ? { until: c.until } : {}), ...(c.do === 'settings' ? { set: c.set } : {}), ...(c.do === 'creature-model' ? { model: c.model, limit: c.limit } : {}), ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
      return r
    },
  }

  function nowView() {
    watch.refresh()
    const b = brain((db) => {
      const row = (sql: string, ...a: (string | number)[]) => db.prepare(sql).get(...a) as Record<string, unknown> | undefined
      const state: Record<string, string> = {}
      for (const r of db.prepare("SELECT key, value FROM state WHERE key IN ('usage','ownWeek','ownFive','ownCostUsd','mind','aliveAt')").all() as { key: string; value: string }[]) state[r.key] = r.value
      let usage: unknown = null
      try { usage = state.usage ? JSON.parse(state.usage) : null } catch { /* unreadable: unknown */ }
      const next = row('SELECT next_wake_at AS nextWakeAt FROM wakes WHERE next_wake_at IS NOT NULL ORDER BY id DESC LIMIT 1')
      // the last day's wakes, for the day strip on Now: when it was awake, and what each wake cost
      const day = (db.prepare(`SELECT *, ${paysOf(db)} AS paid FROM wakes WHERE started_at >= ? OR ended_at IS NULL OR ended_at >= ? ORDER BY id DESC LIMIT ?`)
        .all(now() - DAY, now() - DAY, DAY_WAKES) as { id: number; started_at: number; ended_at: number | null; status: string; cost_usd: number; week_delta: number | null; paid: Pays; kind?: string }[])
        .reverse().map((r) => ({ id: r.id, startedAt: r.started_at, endedAt: r.ended_at, status: r.status, costUsd: r.cost_usd, week: r.week_delta, pays: r.paid, kind: r.kind ?? 'wake' }))
      const goal = row(`SELECT substr(text, 1, ${VOICE_CAP}) AS text, created_at AS createdAt FROM goals WHERE status = 'active' ORDER BY created_at DESC, id DESC LIMIT 1`) ?? null
      const first = row(hasKind(db) ? "SELECT min(started_at) AS at FROM wakes WHERE COALESCE(kind, 'wake') = 'wake'" : 'SELECT min(started_at) AS at FROM wakes')
      const message = row(`SELECT direction, substr(text, 1, ${VOICE_CAP}) AS text, at, read_at AS readAt FROM messages ORDER BY id DESC LIMIT 1`) ?? null
      return {
        local: obj(parseJson(state.mind ?? null)).via === 'relay', // the mind its engine holds now
        // what it thinks with by its own account; not known before it is born, or from an engine that does not keep it
        thinks: state.mind === undefined ? null : obj(parseJson(state.mind)).via === 'relay' ? 'other' : 'claude',
        day, goal, message, firstWakeAt: (first?.at as number | null | undefined) ?? null, goals: goalsWithSteps(db, TODAY_PROJECTS),
        mood: row('SELECT at, label, intensity, note, valence, arousal FROM mood ORDER BY at DESC, id DESC LIMIT 1') ?? null,
        wake: row(`SELECT id, reason, started_at AS startedAt, ended_at AS endedAt, status, cost_usd AS costUsd, week_delta AS week, ${paysOf(db)} AS pays, note FROM wakes ORDER BY id DESC LIMIT 1`) ?? null,
        nextWakeAt: (next?.nextWakeAt as number | undefined) ?? null, aliveAt: Number(state.aliveAt) || null,
        // its own use of this five-hour allowance; none once the allowance has reset (the stored number is from before)
        energy: { usage, ownWeek: Number(state.ownWeek ?? 0), ownFiveHour: fiveResetAt(usage) > now() ? Number(state.ownFive ?? 0) : 0, ownCostUsd: Number(state.ownCostUsd ?? 0), awakeTodayMs: awakeToday(row) },
      }
    })
    const lifecycle = latest(['wake-start', 'wake-end'])
    const decision = latest('decision')
    const tool = latest('model-tool_call')
    const shot = latestShot()
    const alerts = alertsNow(b?.local)
    const p = pauseNow(), onCall = onCallNow(), until = p && o.keeperData ? readPause(o.keeperData)?.until : null
    return {
      brain: b ? 'ok' : 'unavailable',
      mood: b?.mood ?? null, wake: b?.wake ? withCost([b.wake])[0] : null, nextWakeAt: onCall && DONE.has(String(b?.wake?.status)) ? null : b?.nextWakeAt ?? null,
      aliveAt: b?.aliveAt ?? null, // its program says once a minute that it runs, whatever the creature does
      energy: b?.energy ?? null,
      day: withCost(b?.day ?? []),
      goal: b?.goal ?? null, goals: b?.goals ?? [], message: b?.message ?? null, voice: voiceNow(),
      activity: {
        lifecycle: lifecycle ? { type: lifecycle.type, at: lifecycle.at, wakeId: lifecycle.wakeId } : null,
        decision: decision ? { at: decision.at, ...obj(decision.payload) } : null,
        tool: tool ? { at: tool.at, name: obj(tool.payload).name ?? null } : null,
      },
      paused: p ? true : watch.paused === null ? null : false,
      // `until`: when it ends by itself, if it does
      pause: p && { ...p, ...(until ? { until } : {}) },
      // no clock wakes it, only a word from you
      onCall,
      // whether it is kept as it is, and how: who it is (self), or its whole mind (all)
      lock: lockNow(),
      thinks: b?.thinks ?? null,
      timeZone: zoneNow(),
      firstWakeAt: b?.firstWakeAt ?? null,
      shot: shot ? { at: shot.at } : null,
      canvas: canvasNow(),
      alerts: alerts.map(withLevel),
      // without keeper data there is no life cycle here: the fields are left out, and the page shows the one creature as before
      ...(o.keeperData ? { setupDone: setupState().setupDone, creature: creatureNow(), birth: birthNow() } : {}),
      ...(o.society ? { society: o.society() } : {}),
      at: now(),
    }
  }

  /** The last seven days of wakes and long sleeps, oldest first, for the week of dials and a chosen day in Story. */
  function weekView() {
    const rows = brain((db) => db.prepare(
      `SELECT id, ${hasKind(db) ? "COALESCE(kind, 'wake')" : "'wake'"} AS kind, reason, status, started_at AS startedAt, ended_at AS endedAt, note, ${hasTitle(db) ? 'title' : 'NULL'} AS title, cost_usd AS costUsd, week_delta AS week, ${paysOf(db)} AS pays FROM wakes WHERE started_at >= ? OR ended_at IS NULL ORDER BY started_at DESC, id DESC LIMIT ?`,
    ).all(now() - 7 * DAY, WEEK_WAKES + 1) as Row[])
    if (!rows) return { brain: 'unavailable', wakes: [], timeZone: zoneNow(), at: now() }
    const c = capped(rows, WEEK_WAKES)
    return { brain: 'ok', wakes: withWhy(c.rows.reverse()).map((w) => ({ ...asPaid(w), title: titleOf(w.title, w.note) })), ...(c.cut ? { truncated: true } : {}), timeZone: zoneNow(), at: now() }
  }
  // ---- the life cycle
  const setupData = o.globalData ?? o.keeperData
  const setupState = (): SetupState => (setupData ? readSetup(setupData) : { setupDone: true, passwordChanged: false, features: null, experimental: [], agentTalks: false, ticketCards: true, choices: {} })
  /** `read`: readPlain for a file the creature can put something else in the place of. */
  const readJson = (path: string, read = (p: string) => readFileSync(p, 'utf8')): Record<string, unknown> | null => {
    try { const v = JSON.parse(read(path)); return v && typeof v === 'object' ? v : null } catch { return null }
  }
  function birthNow(): { state: 'preparing' | 'failed'; error?: string } | null {
    const b = o.keeperData ? readJson(join(o.keeperData, 'birth.json')) : null
    if (!b || (b.state !== 'preparing' && b.state !== 'failed')) return null
    return { state: b.state, ...(typeof b.error === 'string' ? { error: b.error } : {}) }
  }
  const DAY_MS = 86_400_000
  let drafted: { life: number; name: string | null } | null = null
  /** The name in the file it was woken from. It stays for a life, so it is read once. */
  function draftNameOf(life: number): string | null {
    if (drafted?.life !== life) drafted = { life, name: o.keeperData ? draftName(o.keeperData, life) : null }
    return drafted.name
  }
  /** Whoever lives here now, or the last one if its life is over and no one has been woken since. */
  function creatureNow() {
    if (!o.keeperData) return null
    const lives = readLives(o.keeperData)
    const t = now()
    const kept = lives.at(-1)
    if (!kept) return null
    const last = lifeAt(kept, readPause(o.keeperData), t)
    const name = last.diedAt === null ? (cleanName(brain((db) => (db.prepare("SELECT value FROM state WHERE key = 'name'").get() as { value: string } | undefined)?.value ?? null)) ?? last.name) : last.name
    const life = o.creatureData ? readJson(join(o.creatureData, 'life.json'), readPlain) : null
    const mode = life?.mode === 'alone' || life?.mode === 'with' ? life.mode : last.mode
    const ended = o.creatureData ? readJson(join(o.creatureData, 'ended.json'), readPlain) : null
    const state = last.diedAt !== null ? 'dead' : last.diesAt !== null && t >= last.diesAt ? 'dying' : (brain((db) => (db.prepare('SELECT COUNT(*) AS n FROM wakes').get() as { n: number }).n) ?? 0) === 0 ? 'waking' : 'alive'
    return {
      lifeId: last.lifeId, name, bornAt: last.bornAt, lifespanDays: last.lifespanDays, diesAt: last.diesAt, mode,
      day: Math.floor(((last.diedAt ?? t) - last.bornAt - (last.pausedMs ?? 0)) / DAY_MS) + 1,
      ...(last.pausedMs ? { pausedMs: last.pausedMs } : {}),
      daysLeft: last.diesAt === null ? null : Math.max(0, Math.ceil((last.diesAt - t) / DAY_MS)),
      state, lastWords: last.lastWords ?? (typeof ended?.lastWords === 'string' ? ended.lastWords : null),
      ...(last.temp ? { temp: last.temp } : {}), ...(last.copyOf ? { copyOf: last.copyOf } : {}), ...(last.held ? { held: true as const } : {}), parents: last.parents ?? [], generation: last.generation ?? 1, ...(last.colours ? { colours: last.colours } : {}), ...(last.pattern ? { pattern: last.pattern } : {}),
    }
  }
  const lifeCache = new Map<number, Life>()
  const unread = (l: LifeEntry): Life => withoutBrain({ ...l, lost: 'Its memories cannot be read at the moment.' })
  function brainOf(l: LifeEntry): string | null {
    if (l.diedAt === null) return o.brainPath
    return l.archivePath ? join(l.archivePath, 'brain.db') : null
  }
  function livesView(): Life[] {
    if (!o.keeperData) return []
    return readLives(o.keeperData).reverse().flatMap((l) => {
      const cached = lifeCache.get(l.lifeId)
      if (cached && l.diedAt !== null && cached.archivePath === l.archivePath) return [{ ...cached, ...(l.temp ? { temp: l.temp } : { temp: undefined }) }]
      if (l.lost) return [withoutBrain(l)]
      const b = brainOf(l)
      // one that has not woken yet has no mind, but it lives and its days are known
      if (!b || !existsSync(b)) return l.diedAt === null ? [withoutBrain(l)] : []
      try {
        const v = summary(b, l, now())
        if (l.diedAt !== null && v.lifespanMentions !== null) lifeCache.set(l.lifeId, v)
        return [v]
      } catch (err) { console.error('web: life', l.lifeId, (err as Error).message); return [unread(l)] }
    })
  }
  const lifeById = (id: number) => (o.keeperData ? readLives(o.keeperData).find((l) => l.lifeId === id) ?? null : null)
  // the last Claude status the helper gave; the helper itself calls Claude at most every 10 minutes
  let claudeSeen: ClaudeStatus | null = null
  async function claudeStatus(): Promise<ClaudeStatus> {
    let r: Result
    try { r = await o.send({ do: 'claude-status' }) } catch { r = { ok: false } }
    if (r.ok && r.claude) claudeSeen = r.claude
    return claudeSeen ?? { state: 'not-connected', kind: null, checkedAt: null }
  }
  async function setupView() {
    const s = setupState()
    return { setupDone: s.setupDone, features: s.features, experimental: s.experimental, agentTalks: s.agentTalks, ticketCards: s.ticketCards, choices: s.choices, passwordChanged: s.passwordChanged, timeZone: zoneNow(), claude: await claudeStatus(), ...bareHost }
  }
  // Claude: a secret or a sign-in code goes to the helper and only a status comes back. Changes are few:
  // at most CLAUDE_MAX in CLAUDE_WINDOW, together.
  const CLAUDE_MAX = 10
  const CLAUDE_WINDOW = 15 * 60_000
  let claudeChanges: number[] = []
  async function claudeChange(req: IncomingMessage, res: ServerResponse, what: string) {
    const origin = req.headers.origin
    let same = false
    try { same = origin !== undefined && new URL(origin).host === req.headers.host } catch { /* malformed */ }
    if (!same) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    claudeChanges = claudeChanges.filter((t) => now() - t < CLAUDE_WINDOW)
    if (claudeChanges.length >= CLAUDE_MAX) return json(res, 429, { ok: false, error: 'too many tries; wait a few minutes' })
    claudeChanges.push(now())
    let body: unknown
    try { body = await readBody(req) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const b = obj(body)
    const c: ClaudeCommand =
      what === 'token' ? { do: 'claude-use', kind: b.kind, secret: b.secret }
      : what === 'check' ? { do: 'claude-status', force: true }
      : what === 'login' ? { do: 'claude-login' }
      : what === 'login/code' ? { do: 'claude-code', loginId: b.loginId, code: b.code }
      : { do: 'claude-disconnect' }
    let r: Result
    try { r = await o.send(c) } catch (err) { r = { ok: false, error: (err as Error).message } }
    // only what was done and whether it worked: never the secret or the code
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok } }) } catch { /* it ran */ }
    if (!r.ok) return json(res, 400, { ok: false, error: r.error ?? 'the helper failed' })
    if (c.do === 'claude-login') return json(res, 200, { ok: true, url: r.url, loginId: r.loginId })
    if (r.claude) claudeSeen = r.claude
    // one whose login was refused stays asleep until somebody wakes it, also when it has a login now
    if ((c.do === 'claude-use' || c.do === 'claude-code') && r.claude?.state === 'connected') {
      watch.refresh()
      if (!pausedNow() && watch.alerts().some((a) => a.kind === 'login')) {
        const w = await ask({ do: 'wake-now' })
        if (!w.ok) console.error('web: waking it after its sign-in:', w.error)
      }
    }
    return json(res, 200, { ...claudeView(r.claude ?? null) })
  }
  // ---- models: a key goes to the helper and never comes back; only the fields named here are passed on
  /** `spent`: what was counted; null when that is not known. */
  const modelView = (m: ModelEntry & { broken?: true; free?: true }, spent: Spent | null = null) => ({ id: m.id, name: m.name, provider: m.provider, modelId: m.modelId, deepId: m.deepId, baseUrl: m.baseUrl, keyEnd: m.keyEnd, contextWindow: m.contextWindow, warning: windowWarning(m), test: m.test, ...(m.calm ? { calm: true as const } : {}),
    money: moneyView(m, spent), priceMark: priceMark(m), ...(m.broken ? { broken: true } : {}), ...(m.free ? { free: true } : {}), pictures: m.pictures ?? null, speed: speedOf(m.test) })
  const ask = (c: AnyCommand): Promise<Result> => o.send(c).catch((err): Result => ({ ok: false, error: (err as Error).message }))
  const refusal = (res: ServerResponse, r: Result) => json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
  // ---- genes, and the .genome files that were brought
  const whichOf = (q: URLSearchParams) => ({ ...(q.get('version') ? { version: q.get('version')! } : {}), ...(q.get('life') ? { life: Number(q.get('life')) } : {}) })
  async function genesView(res: ServerResponse, c: GenesCommand) {
    const r = await ask(c)
    return r.ok && r.genes ? json(res, 200, r.genes) : refusal(res, r)
  }
  /** A .genome file to save. */
  async function genomeFile(res: ServerResponse, c: Command | GenomeCommand) {
    const r = await ask(c)
    if (c.do === 'genes-give') try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(c.with ? { with: c.with } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return sendGenome(res, r)
  }
  function sendGenome(res: ServerResponse, r: Result, more: object = {}) {
    if (!r.ok || !r.genome) return refusal(res, r)
    const name = r.genome.name.replace(/[/\\:*?"<>|\p{Cc}\p{Cf}]/gu, ' ').trim() || 'creature'
    const data = Buffer.from(JSON.stringify({ ...r.genome, ...more }, null, 1))
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(data.length), 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="${name.replace(/[^ -~]/g, '_')}.genome"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`)}.genome` })
    return res.end(data)
  }
  async function genomeChange(req: IncomingMessage, res: ServerResponse, id?: string) {
    let c: GenomeCommand
    // the command goes to the helper with its name first: by that it takes more than it does of any other
    const pieces: [string, string][] = []
    try {
      if (id === undefined) {
        const v = await readBody(req, MAX_WHOLE)
        // a file that carries what its agent brings: the list in it is signed, and each of them is known by its checksum
        const { pieces: p, ...genome } = typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}
        if (p !== undefined) for (const [sha, data] of Object.entries(obj(p))) { if (typeof data !== 'string') throw new Error('the files in it cannot be read'); pieces.push([sha, data]) }
        if (pieces.length > MAX_FILES || Buffer.byteLength(JSON.stringify(genome)) > MAX_GENOME + 64 * 1024) throw new Error('this file is too large')
        c = { do: 'genome-add', genome: p === undefined ? v : genome }
      } else c = { do: 'genome-remove', id }
    } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const r = await ask(c)
    // one that does not fit the list stays out, and the list says so
    if (r.ok) for (const [sha256, data] of pieces) await ask({ do: 'genome-piece-add', sha256, data })
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(r.card || id ? { id: r.card?.id ?? id } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r.ok ? json(res, 200, r.card ? { ok: true, genome: r.card } : { ok: true }) : json(res, r.status ?? 400, { ok: false, error: r.error ?? 'the helper failed' })
  }
  // ---- mixing two creatures, the family tree, and today's costs
  const MAX_MIX = 512 * 1024 // a mix of many single things
  /** Whether it was one of these addresses. */
  async function houseRoute(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const method = req.method ?? 'GET', at = /^\/api\/mix(?:\/([a-f0-9]{16})(\/help|\/into)?)?$/.exec(path)
    const known = at ? (at[1] === undefined ? ['POST'] : at[2] === '/help' ? ['POST', 'DELETE'] : at[2] ? ['POST'] : ['GET', 'PUT', 'DELETE']) : path === '/api/family' || path === '/api/costs' || path === '/api/costs/days' ? ['GET'] : path === '/api/lab' ? ['PUT'] : path === '/api/temporary' ? ['GET', 'PUT'] : path === '/api/home' ? ['GET', 'PUT'] : path === '/api/home/over' ? ['POST'] : []
    if (!known.includes(method)) return false
    let b: Record<string, unknown> = {}
    if (method === 'POST' || method === 'PUT') try { b = obj(await readBody(req, MAX_MIX)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    // `do` is first in the line: by it the helper takes a longer one
    // who looks after the home: one that lives here, or later; or it begins anew
    if (path === '/api/home' || path === '/api/home/over') {
      const c: AnyCommand = method === 'GET' ? { do: 'caretaker-get' } : path === '/api/home/over' ? { do: 'caretaker-over' } : b.later === true ? { do: 'caretaker-later' } : { do: 'caretaker-set', creature: typeof b.creature === 'number' ? b.creature : 0 }
      const r = await ask(c)
      if (method !== 'GET') try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(typeof b.creature === 'number' ? { creature: b.creature } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
      if (r.ok && r.home) json(res, 200, { ...r.home, ...(r.creatureId === undefined ? {} : { creatureId: r.creatureId }), ...(r.note ? { note: r.note } : {}) }); else refusal(res, r)
      return true
    }
    if (path === '/api/temporary') {
      const r = await ask(method === 'GET' ? { do: 'temp-get' } : { do: 'temp-rule', days: b.days })
      if (method === 'PUT') try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'temp-rule', ok: r.ok, days: typeof b.days === 'number' ? b.days : null, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
      if (r.ok && r.temporary) json(res, 200, r.temporary); else refusal(res, r)
      return true
    }
    const { do: _d, id: _i, ...said } = b, id = at?.[1] ?? '', make = (c: object) => c as HouseCommand
    const c: HouseCommand = path === '/api/family' ? { do: 'family-get' } : path === '/api/costs' ? { do: 'costs-get' } : path === '/api/costs/days' ? { do: 'costs-days', days: Number(new URL(req.url ?? '', 'http://x').searchParams.get('days') ?? 7) } : path === '/api/lab' ? make({ do: 'lab-set', ...said })
      : !id ? make({ do: 'mix-start', ...said }) : at![2] === '/help' ? (method === 'DELETE' ? { do: 'mix-help-stop', id } : make({ do: 'mix-help', id, ...said })) : at![2] ? make({ do: 'mix-into', id, ...said })
      : method === 'GET' ? { do: 'mix-get', id } : method === 'PUT' ? make({ do: 'mix-set', id, ...said }) : { do: 'mix-drop', id }
    const r = await ask(c)
    // never what was chosen, which is what they think
    if (c.do === 'lab-set' || c.do === 'mix-into' || (c.do === 'mix-help' && c.start === true)) {
      const payload = { do: c.do, ok: r.ok, ...(c.do === 'lab-set' && typeof c.day === 'number' ? { day: c.day } : {}), ...(r.version !== undefined ? { version: r.version } : {}), ...(r.error ? { error: r.error } : {}) }
      try { if (r.creatureId !== undefined && o.noteTo) o.noteTo(r.creatureId, payload); else o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ }
    }
    if (!r.ok) { refusal(res, r); return true }
    json(res, 200, r.family ?? r.costs ?? r.spentDays ?? (c.do === 'mix-help' ? { estimate: r.estimate, ...(r.mix ? { mix: r.mix } : {}) } : r.mix ? { mix: r.mix } : { ok: true, ...(r.creatureId !== undefined ? { creature: r.creatureId, version: r.version, kept: r.kept, ...(r.note ? { note: r.note } : {}) } : {}) }))
    return true
  }
  async function modelsList(res: ServerResponse) {
    const r = await ask({ do: 'model-list' })
    if (!r.ok) return refusal(res, r)
    // the page is shown all the same when the count does not answer: its amounts are then not known
    const spent = r.models?.some((m) => m.money) ? (await ask({ do: 'model-spend' })).spend ?? null : null
    // one that is on its way, or did not get here; when it is ready it is a model like any other
    const f = r.free, offer = f && f.phase !== 'none' && f.phase !== 'ready' ? f.offers.find((x) => x.id === f.id) : undefined
    return json(res, 200, { ...(f && offer ? { free: { phase: f.phase, name: offer.name, have: f.have, bytes: offer.bytes, error: f.error } } : {}), models: (r.models ?? []).map((m) => ({ ...modelView(m, spent), ...(m.shared ? { shared: true, own: m.own ?? [] } : {}), ...(m.lab ? { lab: m.lab } : {}), usedBy: m.usedBy.map((id) => ({ id, name: o.nameOf?.(id) ?? null, ...(m.money ? userView(m, m.given?.find((g) => g.creature === id), spent, id) : {}) })) })) })
  }
  /** What a list says of a model's price, for the form: read with the key that was typed, else with the saved one of the entry `id`. */
  async function modelPrices(res: ServerResponse, { provider, modelId, key, id, ...rest }: Record<string, unknown>) {
    if (Object.keys(rest).length || typeof provider !== 'string' || typeof modelId !== 'string' || (key !== undefined && typeof key !== 'string') || (id !== undefined && !(typeof id === 'string' && /^[a-z0-9]{1,40}$/.test(id)))) return json(res, 400, { ok: false, error: 'a price is asked for with a provider and a model, and with a key or a saved entry' })
    const page = pricePage(provider, modelId)
    if (page === null) return json(res, 400, { ok: false, error: 'there is no price list for this provider' })
    const r = await ask({ do: 'model-prices', provider, modelId, ...(key ? { key } : {}), ...(id ? { id } : {}) })
    if (!r.ok || !r.listed) return refusal(res, r)
    const { price, contextWindow, varies, missing, open } = r.listed
    return json(res, 200, { price, contextWindow, page, ...(varies ? { varies } : {}), ...(missing ? { missing } : {}), ...(open ? { open } : {}) })
  }
  /** Adds, changes, removes, tests or looks up a model, or gives one to this creature. */
  async function modelChange(req: IncomingMessage, res: ServerResponse, what: 'add' | 'change' | 'remove' | 'test' | 'look' | 'prices' | 'largest' | 'give', id = '') {
    // the house asks its paired computers without a page
    if (req.headers.origin === undefined && !(o.trusted && what === 'give')) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    let b: Record<string, unknown> = {}
    try { if (what !== 'remove' && what !== 'test') b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    // on a paired computer: the plan that is connected here, or a model of its house
    if (o.trusted && b.model !== CLAUDE && !isFarModel(b.model)) return json(res, 409, { ok: false, error: ELSEWHERE })
    if (what === 'prices') return modelPrices(res, b)
    if (what === 'look') {
      let url: string, key: string | null
      const provider = isPaid(b.provider) ? b.provider : 'local'
      try { url = isPaid(provider) ? BASE[provider] : checkUrl(b.baseUrl); key = checkKey(b.key) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      try { return json(res, 200, { models: await look(o.reach?.(url) ?? url, key, undefined, provider) }) } catch (err) { return err instanceof KeyRefused && isPaid(provider) ? json(res, 400, { ok: false, error: keyNo(provider) }) : json(res, 502, { ok: false, error: (err as Error).message }) }
    }
    // the most one answer can cost at a price that is not saved yet
    if (what === 'largest') {
      const price = cleanPrice(b.price), deepPrice = cleanPrice(b.deepPrice)
      if (!price || (b.deepPrice != null && !deepPrice)) return json(res, 400, { ok: false, error: 'that is not a price: each part must be a number of dollars from 0 to 10,000' })
      const window = (b.contextWindow ?? null) as number | null
      if (window !== null && !(Number.isSafeInteger(window) && window >= 1 && window <= 100_000_000)) return json(res, 400, { ok: false, error: 'the context window must be a whole number of tokens' })
      const provider = isPaid(b.provider) ? b.provider : 'local'
      return json(res, 200, { largest: up(usd(largestOf({ provider, contextWindow: window, money: { price, deepPrice } } as ModelEntry))) })
    }
    const c: Command | ModelCommand =
      what === 'add' ? { do: 'model-add', set: b }
      : what === 'change' ? { do: 'model-change', id, set: b }
      : what === 'remove' ? { do: 'model-remove', id }
      : what === 'test' ? { do: 'model-test', id }
      : { do: 'creature-model', model: b.model, limit: b.limit }
    const r = await ask(c)
    const model = r.model?.id ?? (what === 'give' ? (typeof b.model === 'string' ? b.model.slice(0, 100) : undefined) : id || undefined)
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(model ? { model } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    if (!r.ok) return refusal(res, r)
    return json(res, 200, r.model ? modelView(r.model) : { ok: true, ...(r.waiting ? { waiting: true } : {}) })
  }
  /** The small free model on this machine: what there is and how far it is; begun; or stopped and deleted. */
  async function freeModel(req: IncomingMessage, res: ServerResponse, what: 'get' | 'start' | 'stop') {
    if (what !== 'get' && req.headers.origin === undefined) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    let id: unknown
    try { if (what === 'start') id = obj(await readBody(req)).id } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const r = await ask(what === 'get' ? { do: 'model-free' } : what === 'start' ? { do: 'model-free-start', id } : { do: 'model-free-stop' })
    if (what !== 'get') try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: `model-free-${what}`, ok: r.ok, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r.ok && r.free ? json(res, 200, r.free) : refusal(res, r)
  }
  // ---- signing in with ChatGPT, so that its models are used with the person's own plan
  /** The port at which the browser finds this house on its own computer; null when it is on another one. */
  function portHere(req: IncomingMessage): number | null {
    try {
      const u = new URL(`http://${req.headers.host}`)
      return ['localhost', '127.0.0.1'].includes(u.hostname) && String(req.headers.origin).startsWith('http:') ? Number(u.port || 80) : null
    } catch { return null }
  }
  /** Where the browser finds this house, as it said itself; the origin was compared with the host before. */
  const hereAt = (req: IncomingMessage): string | null => { const o = req.headers.origin; return typeof o === 'string' && /^https?:\/\/[^/]{1,250}$/.test(o) ? o : null }
  async function planRoute(req: IncomingMessage, res: ServerResponse, what: string) {
    const method = req.method ?? 'GET'
    if (method === 'GET') {
      if (what === '/models') { const r = await ask({ do: 'model-plan-models' }); return r.ok ? json(res, 200, { models: r.offers }) : refusal(res, r) }
      const r = what ? null : await ask({ do: 'model-plan' })
      return !r ? json(res, 404, { ok: false, error: 'not found' }) : r.ok ? json(res, 200, r.plan) : refusal(res, r)
    }
    if (req.headers.origin === undefined) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    let c: ModelCommand
    const port = portHere(req)
    if (method === 'POST' && what === '/login') c = { do: 'model-plan-login', port }
    else if (method === 'POST' && what === '/address') { try { c = { do: 'model-plan-finish', address: obj(await readBody(req)).address } } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) } }
    else if (method === 'DELETE' && !what) c = { do: 'model-plan-out' }
    else return json(res, 404, { ok: false, error: 'not found' })
    const r = await planAsk(c)
    return r.ok ? json(res, 200, { ...r.plan, ...(r.url ? { url: r.url, direct: port !== null } : {}) }) : refusal(res, r)
  }
  /** Noted without the address or the account. */
  async function planAsk(c: ModelCommand): Promise<Result> {
    const r = await ask(c)
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r
  }
  const SIGNED_BACK: readonly string[] = [GOOGLE_BACK, GITHUB_BACK, SERVICE_BACK]
  /** Where OpenAI, a service that somebody connects, or evoflock.com on its way sends the browser after the sign-in. It may be another browser than the one that is logged in here, so nobody is
   *  asked for a login: the word in the address, which only this sign-in has, is what counts. */
  async function planBack(req: IncomingMessage, res: ServerResponse) {
    const state = new URL(req.url!, 'http://127.0.0.1').searchParams.get('state')
    // without one it is nobody's, and leaves no line in the log
    const what = SIGNED_BACK.some((p) => req.url!.startsWith(`${p}?`)) ? 'connection-signed' as const : 'model-plan-finish' as const
    const r: Result = state && req.url!.length <= 8000 ? await ask({ do: what, address: `http://127.0.0.1${req.url}` }) : { ok: false, error: 'This is not the end of a sign-in.' }
    if (r.ok) try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: what, ok: true } }) } catch { /* it ran */ }
    res.writeHead(r.ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
    res.end(signedPage(r.ok ? { what: kindOf(r.connect?.about?.kind)?.name } : { why: r.error ?? 'Start the sign-in again.' }))
  }
  async function modelNow(res: ServerResponse) {
    const r = await ask({ do: 'creature-model-get' })
    return r.ok && r.mind ? json(res, 200, { model: r.mind.model, limit: r.mind.limit, waiting: r.mind.waiting, before: r.mind.before }) : refusal(res, r)
  }
  // ---- accounts for all creatures: a secret goes to the helper and never comes back; only the fields named here are passed on
  const withName = (id: number) => ({ id, name: o.nameOf?.(id) ?? null })
  async function sharedList(res: ServerResponse) {
    const r = await ask({ do: 'account-list' })
    if (!r.ok || !r.shared) return refusal(res, r)
    return json(res, 200, {
      accounts: r.shared.accounts.map((a) => ({ id: a.id, service: a.service, username: a.username, note: a.note ?? '', who: a.who.map((w) => ({ ...withName(w.creature), ...(w.differs ? { differs: true } : {}), ...(w.missing ? { missing: true } : {}) })), others: a.others.map(withName) })),
      creatures: r.shared.creatures.map((c) => ({ ...withName(c.creature), ...(c.unreadable ? { unreadable: true } : {}) })),
      own: r.shared.own.map((a) => ({ creature: withName(a.creature), service: a.service, username: a.username, note: a.note ?? '' })),
    })
  }
  async function sharedChange(req: IncomingMessage, res: ServerResponse, what: 'add' | 'change' | 'remove' | 'give', id = '', creature = 0) {
    if (req.headers.origin === undefined) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    let b: Record<string, unknown> = {}
    try { if (what !== 'remove') b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const c: AccountCommand =
      what === 'add' ? { do: 'account-add', account: b }
      : what === 'change' ? { do: 'account-change', id, set: b }
      : what === 'remove' ? { do: 'account-remove', id }
      : { do: 'account-give', id, creature, give: b.give }
    const r = await ask(c)
    // only who the account is: never the secret or the note
    const which = r.account ? { service: r.account.service, username: r.account.username } : {}
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...which, ...(what === 'give' ? { creature } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    // each creature whose file was written, also when not all were: its log explains the change of the file
    for (const w of r.wrote ?? []) try { o.noteTo?.(w.creature, { do: w.do, ok: true, ...which }) } catch { /* it ran */ }
    if (!r.ok) return json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed', ...(r.who ? { who: r.who.map(withName) } : {}) })
    return json(res, 200, { ok: true, id: r.account?.id, ...(r.who ? { who: r.who.map(withName), note: r.note } : {}) })
  }
  const roleRoutes = o.house ? rolePages({ ask, json, readBody, house: o.house.roles, log: (payload, creature) => {
    try { if (creature === undefined) o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }); else o.noteTo?.(creature, payload) } catch { /* it ran */ }
  } }) : undefined
  const accessRoutes = o.house ? accessPages({ ask, json, readBody, house: o.house.roles, settle: () => roleRoutes?.settle() ?? Promise.resolve(), log: (payload) => { try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } } }) : undefined
  const trialRoutes = trialPages({ ask, json, readBody, file: sendGenome, ...(o.ticket ? { ticket: o.ticket } : {}), ...(o.official ? { official: o.official } : {}), ...(o.jobs ? { jobs: o.jobs } : {}), log: (payload, creature) => {
    try { if (creature !== undefined && o.noteTo) o.noteTo(creature, payload); else o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ }
  } })
  const doorRoute = doorPages({ ask, json })
  const farHome = o.boardDb ? dirname(dirname(o.boardDb)) : o.keeperData
  /** A creature of a paired computer by the number the house knows it by, as the pages name it. */
  const farName = (id: number) => { const g = id >= REMOTE_BASE && farHome ? remoteIds(farHome).get(id) : undefined; return g ? { id: g, name: (o.federation?.fed.creatures().find((c) => c.id === g)?.name as string | undefined) ?? null } : null }
  const farWays = o.federation && farHome ? {
    withName: (id: number) => farName(id) ?? withName(id),
    farCreatures: () => o.federation!.fed.creatures().filter((c) => c.alive !== false).map((c) => ({ id: c.id, name: typeof c.name === 'string' ? c.name : null })),
    far: async (host: string, n: number, way: boolean) => {
      const c = o.federation!.hosts.byId(host) ? o.federation!.fed.creatures().find((x) => x.id === `${host}:${n}`) : undefined
      const life = Number(c?.lifeId)
      if (!c || !Number.isSafeInteger(life)) return 'nobody lives there, or that computer cannot be reached right now'
      let mark: string | undefined
      if (way) try {
        const r = await o.federation!.fed.request(host, 'PUT', '/api/far', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ creature: n, connections: true })))
        const said = obj(JSON.parse((await r.body()).toString('utf8') || '{}'))
        if (r.status === 404) return 'that computer has to be updated before it can use a connection of the house'
        if (r.status !== 200 || typeof said.mark !== 'string') return String(said.error ?? 'that computer could not make a way in for it')
        mark = said.mark
      } catch { return 'that computer cannot be reached right now' }
      return { creature: remoteId(farHome, host, n), far: { host, life, ...(mark ? { mark } : {}) } }
    },
  } : {}
  const connectionRoute = connectionPages({ now, portHere, hereAt, ...(setupData ? { looks: { dir: setupData, tokens: () => readFileSync(join(publicDir, 'tokens.css'), 'utf8') } } : {}), ...(setupData ? { pictures: join(setupData, 'kind-pictures') } : {}), ask, json, readBody, withName, ...farWays, log: (payload) => { try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } } })
  const fileRoute = setupData ? housePages({ dir: join(setupData, 'moving'), ask, json, readBody, log: (payload) => { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } }) : null
  const keeping = setupData ? keepFor(join(setupData, 'kept'), now) : null
  const nightlyRoute = keeping ? nightlyPages({ ask, json, readBody, keeping, log: (payload) => { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } }) : null
  const lookRoute = setupData ? lookPages({ dir: setupData, tokens: () => readFileSync(join(publicDir, 'tokens.css'), 'utf8'), now, json, readBody, log: (payload) => { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } }) : null
  const packageRoute = packagePages({ ask, json, log: (payload) => { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } })
  const experimentRoute = experimentPages({ ask, json, readBody, log: (payload) => { try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } } })
  // ending a life: its name typed back, a same-origin request, and at most END_MAX tries in END_WINDOW
  const END_MAX = 5
  const END_WINDOW = 15 * 60_000
  let endTries: number[] = []
  async function endLife(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin
    let same = false
    try { same = origin !== undefined && new URL(origin).host === req.headers.host } catch { /* malformed */ }
    if (!same) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    endTries = endTries.filter((t) => now() - t < END_WINDOW)
    if (endTries.length >= END_MAX) return json(res, 429, { ok: false, error: 'too many tries; wait a few minutes' })
    endTries.push(now())
    let body: unknown
    try { body = await readBody(req) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const c: Command = { do: 'creature-end', confirmName: obj(body).name as string }
    let r: Result
    try { r = await o.send(c) } catch (err) { r = { ok: false, error: (err as Error).message } }
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    if (r.ok) return json(res, 200, { ok: true, lifeId: r.lifeId })
    return json(res, 409, { ok: false, error: r.error ?? 'the helper failed' })
  }
  const claudeView = (st: ClaudeStatus | null) => {
    const v = st ?? { state: 'not-connected', kind: null, checkedAt: null }
    return { state: v.state, kind: v.kind, checkedAt: v.checkedAt, providers: PROVIDERS }
  }
  const STEP_KEYS: Record<string, string[]> = {
    mind: ['models'], limits: ['quota', 'weeklyShare', 'fiveHourReserve', 'weeklyReserve'], day: ['schedule', 'profiles', 'nightStartHour', 'nightEndHour'],
  }
  async function setupStep(req: IncomingMessage, res: ServerResponse) {
    if (!setupData || o.scoped) return json(res, 404, { ok: false, error: 'not found' })
    let body: unknown
    try { body = await readBody(req) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const { step, data } = obj(body)
    const d = obj(data)
    const s = setupState()
    if (step === 'password') {
      if (typeof d.password !== 'string' || d.password.length < 8 || d.password.length > 200) return json(res, 400, { ok: false, error: 'the password must be 8 to 200 characters' })
      writePasswordHash(setupData, hashPassword(d.password))
      onlyHere(cookieOf(req))
      writeSetup(setupData, { ...s, passwordChanged: true })
    } else if (typeof step === 'string' && STEP_KEYS[step]) {
      const extra = Object.keys(d).filter((k) => !STEP_KEYS[step]!.includes(k))
      if (extra.length) return json(res, 400, { ok: false, error: `unexpected fields: ${extra.join(', ')}` })
      let set: Record<string, unknown>
      try { set = checkPatch(d) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      let r: Result
      try { r = await o.send({ do: 'settings', set }) } catch (err) { r = { ok: false, error: (err as Error).message } }
      if (!r.ok) return json(res, 502, { ok: false, error: r.error ?? 'helper failed' })
      writeSetup(setupData, { ...s, choices: { ...s.choices, ...set } })
    } else if (step === 'safety') {
      const keys = ['backups', 'alerts', 'saidVsDid'] as const
      if (Object.keys(d).length !== 3 || !keys.every((k) => typeof d[k] === 'boolean')) return json(res, 400, { ok: false, error: 'safety must give backups, alerts and saidVsDid as true or false' })
      writeSetup(setupData, { ...s, choices: { ...s.choices, safety: { backups: d.backups as boolean, alerts: d.alerts as boolean, saidVsDid: d.saidVsDid as boolean } } })
    } else if (step === 'features') {
      const f = d.features
      if (Object.keys(d).length !== 1 || (f !== null && !(Array.isArray(f) && f.every((x) => FEATURES.includes(x as Feature))))) return json(res, 400, { ok: false, error: `features must be a list of ${FEATURES.join(', ')}, or null for all of them` })
      writeSetup(setupData, { ...s, features: f === null ? null : FEATURES.filter((x) => (f as unknown[]).includes(x)) })
    } else if (step === 'experimental') {
      const f = d.experimental
      if (Object.keys(d).length !== 1 || !(Array.isArray(f) && f.every((x) => EXPERIMENTS.includes(x as Experiment)))) return json(res, 400, { ok: false, error: `experimental must be a list of ${EXPERIMENTS.join(', ')}` })
      const on = EXPERIMENTS.filter((x) => (f as unknown[]).includes(x))
      writeSetup(setupData, { ...s, experimental: on })
      // the chat tells every engine with its next call; one that hears nothing goes on as before
      try { o.chat?.tries(on) } catch (err) { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'error', payload: { where: 'experimental', error: (err as Error).message } }) }
    } else if (step === 'talks') {
      if (Object.keys(d).length !== 1 || typeof d.agentTalks !== 'boolean') return json(res, 400, { ok: false, error: 'agentTalks must be true or false' })
      writeSetup(setupData, { ...s, agentTalks: d.agentTalks })
    } else if (step === 'tickets') {
      if (Object.keys(d).length !== 1 || typeof d.ticketCards !== 'boolean') return json(res, 400, { ok: false, error: 'ticketCards must be true or false' })
      writeSetup(setupData, { ...s, ticketCards: d.ticketCards })
    } else if (step === 'zone') {
      const from = zoneNow(), zone = d.zone
      if (Object.keys(d).length !== 1 || !isZone(zone)) return json(res, 400, { ok: false, error: 'zone must be a time zone, like Europe/Berlin' })
      let r: Result
      try { r = await o.send({ do: 'zone-set', zone }) } catch (err) { r = { ok: false, error: (err as Error).message } }
      if (!r.ok) return json(res, 502, { ok: false, error: r.error ?? 'helper failed' })
      // what was planned by the clock of the home stays at its hour; what was planned by another one stays as it is
      try { o.moved?.(from, zone) } catch (err) { console.error('web: what repeats could not be moved to the new time zone', err); return json(res, 500, { ok: false, error: wentWrong(err, 'The time zone is changed, but what repeats still goes by the old one. Set its times again.') }) }
    } else if (step === 'done') {
      writeSetup(setupData, { ...s, setupDone: true })
    } else return json(res, 400, { ok: false, error: 'step must be password, features, experimental, talks, tickets, zone, mind, limits, day, safety or done' })
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-setup', payload: { step } }) } catch { /* the step is kept */ }
    return json(res, 200, { ok: true, setup: await setupView() })
  }
  async function helperCall(req: IncomingMessage, res: ServerResponse, make: (b: Record<string, unknown>) => Command, read?: Record<string, unknown>, after?: (r: Result) => void) {
    let body: unknown = read
    try { if (read === undefined) body = await readBody(req) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const c = make(obj(body))
    let r: Result
    try { r = await o.send(c) } catch (err) { r = { ok: false, error: (err as Error).message } }
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    if (r.ok) after?.(r)
    const { status: _s, ...out } = r
    return json(res, r.ok ? 200 : 409, out)
  }
  /** One that lives here comes for tasks from now on, or the other way round. */
  async function roomRoute(req: IncomingMessage, res: ServerResponse) {
    let b: Record<string, unknown>
    try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const r = await ask({ do: 'room-set', memory: b.memory })
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'room-set', ok: r.ok, ...(typeof b.memory === 'number' ? { memory: b.memory } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r.ok ? json(res, 200, { ok: true }) : json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
  }
  async function purposeRoute(req: IncomingMessage, res: ServerResponse) {
    let is: unknown
    try { is = obj(await readBody(req)).category } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const c = creatureNow()
    if (!o.purposes || !c) return json(res, 404, { ok: false, error: 'nobody lives here' })
    if (!isCategory(is)) return json(res, 400, { ok: false, error: 'There is no such category.' })
    o.purposes.chooseAgent(o.siteId ?? 1, c.lifeId, is)
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'purpose-set', ok: true, category: is } }) } catch { /* it is kept */ }
    return json(res, 200, { ok: true })
  }
  /** One that is here only for some work: its person keeps it, or lets it go now. `life`: one that has left. */
  async function temporaryRoute(req: IncomingMessage, res: ServerResponse) {
    let b: Record<string, unknown>
    try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    if ((b.keep === true) === (b.end === true)) return json(res, 400, { ok: false, error: 'say keep: true or end: true' })
    const c = b.keep === true ? { do: 'temp-keep' as const, ...(b.life === undefined ? {} : { life: b.life }) } : { do: 'temp-end' as const }
    const r = await ask(c)
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...(typeof b.life === 'number' ? { life: b.life } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r.ok ? json(res, 200, { ok: true }) : json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
  }
  async function onTaskRoute(req: IncomingMessage, res: ServerResponse) {
    let b: Record<string, unknown>
    try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const r = await ask({ ...b, do: 'task-set' })
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'task-set', ok: r.ok, ...(typeof b.minutes === 'number' || b.minutes === null ? { minutes: b.minutes } : {}), ...(typeof b.agents === 'boolean' ? { agents: b.agents } : {}), ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
    return r.ok ? json(res, 200, { ok: true }) : json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
  }
  /** What a creature may use of the computer. */
  async function boundsRoute(req: IncomingMessage | null, res: ServerResponse) {
    let c: BoundsCommand = { do: 'bounds-get' }
    if (req) {
      let b: Record<string, unknown>
      try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      c = { ...b, do: 'bounds-set' }
    }
    const r = await ask(c)
    if (req) try {
      const set = Object.fromEntries((['internet', 'commands'] as const).flatMap((k) => { const v = (c as Record<string, unknown>)[k]; return typeof v === 'boolean' ? [[k, v]] : [] }))
      o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...set, ...(r.error ? { error: r.error } : {}) } })
    } catch { /* it ran */ }
    if (!r.ok || !r.bounds) return json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
    return json(res, 200, { bounds: r.bounds })
  }
  /** How steady it is: what of it is fixed, and its mark. See steady.ts. */
  async function steadyNow() {
    const r = await ask({ do: 'bounds-get' })
    // where nothing can be switched off, it has everything
    const reach = r.ok && r.bounds ? { internet: r.bounds.internet, commands: r.bounds.commands } : r.status === 409 && /switched off/.test(r.error ?? '') ? { internet: true, commands: true } : null
    const m = await ask({ do: 'creature-model-get' })
    return steady(factsOf({ brain: o.brainPath, data: o.creatureData ?? join(o.brainPath, '..'), ...(o.backupDir ? { backups: o.backupDir } : {}), reach, calm: m.ok && m.mind?.model?.calm === true }), now())
  }
  function download(res: ServerResponse, id: number) {
    const l = lifeById(id)
    // only a life that is over, and only the archive lives.json names
    if (!l || l.diedAt === null || !l.archivePath) return json(res, 404, { error: 'no archive for that life' })
    const name = l.archivePath.split('/').filter(Boolean).at(-1)!
    const parent = l.archivePath.slice(0, l.archivePath.length - name.length) || '/'
    const tar = spawn('tar', ['-czf', '-', '-C', parent, name], { stdio: ['ignore', 'pipe', 'ignore'] })
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="life-${name}.tar.gz"` })
    tar.stdout.pipe(res)
    tar.on('error', () => res.destroy())
  }

  /** Today: its projects (goals) and, for each wake of the last day, what it did, counted from its tool calls. */
  function todayView() {
    type W = { id: number; reason: string; started_at: number; ended_at: number | null; status: string; note: string | null; title: string | null }
    const b = brain((db) => {
      const projects = goalsWithSteps(db, TODAY_PROJECTS)
      const goalText = new Map((db.prepare('SELECT id, text FROM goals').all() as { id: number; text: string }[]).map((g) => [g.id, g.text]))
      const wakes = db.prepare(`SELECT id, reason, started_at, ended_at, status, note, ${hasTitle(db) ? 'title' : 'NULL AS title'} FROM wakes WHERE COALESCE(kind, 'wake') = 'wake' AND (started_at >= ? OR ended_at IS NULL OR ended_at >= ?) ORDER BY id DESC LIMIT ?`)
        .all(now() - DAY, now() - DAY, DAY_WAKES) as W[]
      return { projects, goalText, wakes }
    })
    if (!b) return { brain: 'unavailable', projects: [], wakes: [], at: now() }
    const calls = new Map<number, { name: string; at: number; input: Record<string, unknown> }[]>()
    if (b.wakes.length) {
      const rows = o.log.db.prepare(
        `SELECT wake_id AS id, at, payload FROM events WHERE type = 'model-tool_call' AND wake_id IN (${b.wakes.map(() => '?').join(',')}) ORDER BY seq`,
      ).all(...b.wakes.map((w) => w.id)) as { id: number; at: number; payload: string }[]
      for (const r of rows) {
        const p = obj(parseJson(r.payload))
        const name = String(p.name ?? '?').replace(/^mcp__[^_]+__/, '')
        calls.set(r.id, [...(calls.get(r.id) ?? []), { name, at: r.at, input: obj(p.input) }])
      }
    }
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
    return {
      brain: 'ok',
      at: now(),
      projects: b.projects,
      wakes: b.wakes.map((w) => {
        const cs = calls.get(w.id) ?? []
        const goals: string[] = [], files: string[] = [], said: string[] = [], saidAt: number[] = []
        let web = 0
        for (const c of cs) {
          const goal = c.name === 'set_goal' ? str(c.input.text) : c.name === 'update_goal' ? (b.goalText.get(Number(c.input.id)) ?? null) : null
          if (goal && !goals.includes(goal)) goals.push(goal.slice(0, VOICE_CAP))
          const file = FILE_TOOLS.has(c.name) ? str(c.input.file_path) ?? str(c.input.notebook_path) : null
          if (file && !files.includes(file)) files.push(file)
          if (['WebSearch', 'WebFetch', 'read_page'].includes(c.name)) web++
          const t = c.name === 'say' ? str(c.input.text) : null
          if (t) { said.push(t.slice(0, VOICE_CAP)); saidAt.push(c.at) }
        }
        return {
          id: w.id, reason: w.reason, status: w.status, startedAt: w.started_at, endedAt: w.ended_at,
          lengthMs: (w.ended_at ?? now()) - w.started_at, note: w.note, title: titleOf(w.title, w.note), goals, tools: cs.length, files: files.slice(0, TODAY_FILES), filesTotal: files.length, web, said, /** when, one for each */ saidAt,
        }
      }),
    }
  }

  function wakesView(before: number) {
    type WakeRow = { id: number; reason: string; started_at: number; ended_at: number | null; status: string; cost_usd: number; week_delta: number | null; paid: Pays; note: string | null; kind?: string; title?: string | null }
    const rows = brain((db) => {
      const wakes = db.prepare(`SELECT *, ${paysOf(db)} AS paid FROM wakes WHERE id < ? ORDER BY id DESC LIMIT ?`).all(before, PAGE_SIZE) as WakeRow[]
      const sleeps = new Map<number, unknown>()
      try { // a v2 brain has no sleeps table
        const q = db.prepare(`SELECT wake_id, status, error, applied FROM sleeps WHERE wake_id IN (${wakes.map(() => '?').join(',')})`)
        for (const r of q.all(...wakes.map((w) => w.id)) as { wake_id: number; status: string; error: string | null; applied: string | null }[]) {
          sleeps.set(r.wake_id, { status: r.status, error: r.error, applied: parseJson(r.applied) })
        }
      } catch { /* no sleeps: every wake gets null */ }
      return wakes.map((r) => ({
        id: r.id, reason: r.reason, startedAt: r.started_at, endedAt: r.ended_at, status: r.status, costUsd: r.cost_usd, week: r.week_delta, pays: r.paid, note: r.note,
        title: titleOf(r.title, r.note), kind: r.kind ?? 'wake', sleep: sleeps.get(r.id) ?? null,
      }))
    })
    if (!rows) return { brain: 'unavailable', wakes: [] }
    const actions = new Map<number, string[]>()
    if (rows.length) {
      const q = o.log.db.prepare(
        `SELECT wake_id AS id, json_extract(payload, '$.name') AS name FROM events WHERE type = 'model-tool_call' AND wake_id IN (${rows.map(() => '?').join(',')}) ORDER BY seq`,
      ).all(...rows.map((r) => r.id)) as { id: number; name: string | null }[]
      for (const r of q) actions.set(r.id, [...(actions.get(r.id) ?? []), String(r.name ?? '?')])
    }
    return { brain: 'ok', wakes: withCost(withWhy(rows)).map((r) => ({ ...r, actions: actions.get(r.id) ?? [] })) }
  }

  function wakeView(id: number) {
    const wake = brain((db) => {
      const r = db.prepare(
        `SELECT id, reason, started_at AS startedAt, ended_at AS endedAt, status, cost_usd AS costUsd, week_delta AS week, ${paysOf(db)} AS pays, note, ${hasTitle(db) ? 'title' : 'NULL AS title'} FROM wakes WHERE id = ?`,
      ).get(id) as Row | undefined
      return r ? { ...withCost([r])[0]!, title: titleOf(r.title, r.note) } : null
    })
    // wake ids start again with each life: events from before this wake began belong to an earlier life
    const w = wake as { startedAt?: number } | null
    const all = o.log.byWake(id).filter((e) => !w?.startedAt || e.at >= w.startedAt - 60_000)
    const thread = threadOf(all)
    return { wake, events: all.slice(-MAX_WAKE_EVENTS), truncated: all.length > MAX_WAKE_EVENTS, thread: thread.slice(-MAX_THREAD), ...(thread.length > MAX_THREAD ? { threadTruncated: true } : {}) }
  }

  /** Every step of a wake, for the page or whole as a file. */
  function wakeSteps(res: ServerResponse, id: number, file: boolean) {
    const r = brain((db) => {
      const w = db.prepare(`SELECT id, started_at AS startedAt, ended_at AS endedAt, status, ${hasKind(db) ? "COALESCE(kind, 'wake')" : "'wake'"} AS kind, cost_usd AS costUsd, week_delta AS week, ${paysOf(db)} AS pays, note, ${hasTitle(db) ? 'title' : 'NULL AS title'} FROM wakes WHERE id = ?`).get(id) as { id: number; startedAt: number; endedAt: number | null; status: string; kind: string; costUsd: number | null; week: number | null; pays: Pays; note: string | null; title: string | null } | undefined
      const since = (at: number) => (db.prepare('SELECT count(*) AS n FROM wakes WHERE started_at > ?').get(at) as { n: number }).n
      let before: { version: string; at: number } | null = null
      if (w && o.backupDir && !file) try { before = versionBefore(o.backupDir, w.startedAt) } catch { /* the list of its versions cannot be read */ }
      return { w, before: before && { ...before, wakes: since(before.at) } }
    })
    if (!r) return json(res, 200, { brain: 'unavailable' })
    if (!r.w) return json(res, 404, { error: 'no such wake' })
    const { note: said, costUsd: _, week: _w, pays, title: given, ...wake } = r.w
    const title = titleOf(given, said), t = now()
    const { costUsd: cost, week = null } = withCost([r.w])[0]!
    const all = stepsOf(o.log.db, wake, o.creatureUid ?? -1, t)
    if (file) {
      const data = Buffer.from(stepsText({ ...all, name: creatureNow()?.name ?? null, title, wake, cost, pays, week, now: t, timeZone: zoneNow() }))
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': String(data.length), 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox", 'content-disposition': `attachment; filename="wake-${id}-steps.txt"` })
      return res.end(data)
    }
    return json(res, 200, { brain: 'ok', wake: { ...wake, title }, cost, pays, ...(pays === 'plan' ? { week } : {}), awakeMs: (wake.endedAt ?? t) - wake.startedAt, open: all.open, changed: all.changed,
      steps: cutSteps(all.steps.slice(0, MAX_STEPS)), ...(all.steps.length > MAX_STEPS ? { truncated: true } : {}), before: r.before, timeZone: zoneNow() })
  }

  /** `live`: only what is still on its mind, all of it in parts, in order of id: the next part comes after the id `next`. */
  function brainView(q: string, at: number | null, limit: number, live: { after: number } | null = null) {
    const r = brain((db) => {
      if (!isV3(db)) return null
      const where: string[] = []
      const args: (string | number)[] = []
      if (at !== null) { where.push('created_at <= ?'); args.push(at) }
      if (live) where.push('archived = 0')
      if (q) {
        const like = '%' + likeEscape(q) + '%'
        const hit = "SELECT id FROM nodes WHERE text LIKE ? ESCAPE '\\'"
        where.push(`(text LIKE ? ESCAPE '\\' OR id IN (SELECT to_node FROM links WHERE from_node IN (${hit})) OR id IN (SELECT from_node FROM links WHERE to_node IN (${hit})))`)
        args.push(like, like, like)
      }
      const total = live ? (db.prepare(`SELECT count(*) AS n FROM nodes WHERE ${where.join(' AND ')}`).get(...args) as { n: number }).n : 0
      if (live) { where.push('id > ?'); args.push(live.after) }
      const rows = db.prepare(
        `SELECT ${NODE_COLS}${hasTopics(db) ? ', topic' : ''}, last_used_at AS lastUsedAt, ${USED_AT} AS base FROM nodes ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${live ? 'id' : 'strength DESC, id'} LIMIT ?`,
      ).all(...args, limit + 1) as Row[]
      const truncated: Record<string, true> = {}
      const nc = capped(rows, limit)
      if (nc.cut) truncated.nodes = true
      const nodes: Row[] = nc.rows.map(({ base, ...n }) => ({ ...n, goesAt: n.archived === 1 ? null : Math.round(goesAt({ base: base as number, strength: n.strength as number })), archived: n.archived === 1 && (at === null || n.archivedAt === null || (n.archivedAt as number) <= at) }))
      const ids = nodes.map((n) => n.id as number)
      let links: Row[] = []
      if (ids.length) {
        // in parts, a link comes with the memory it goes from; the other end may be in another part
        const lw = ['l.from_node IN (' + marks(ids.length) + ')', live ? 'l.archived = 0 AND l.to_node IN (SELECT id FROM nodes WHERE archived = 0)' : 'l.to_node IN (' + marks(ids.length) + ')']
        const la: number[] = live ? [...ids] : [...ids, ...ids]
        if (at !== null) { lw.push('(l.created_at IS NULL OR l.created_at <= ?)'); la.push(at) }
        const lc = capped(db.prepare(
          `SELECT l.from_node AS "from", l.to_node AS "to", l.kind, l.weight, l.archived, l.archived_at AS archivedAt FROM links l WHERE ${lw.join(' AND ')} ORDER BY l.weight DESC LIMIT ?`,
        ).all(...la, MAX_GRAPH_LINKS + 1) as Row[], MAX_GRAPH_LINKS)
        if (lc.cut) truncated.links = true
        links = lc.rows.map((l) => ({
          from: l.from, to: l.to, kind: l.kind, weight: l.weight,
          archived: l.archived === 1 && (at === null || l.archivedAt === null || (l.archivedAt as number) <= at),
        }))
      }
      const range = db.prepare('SELECT min(created_at) AS first, max(created_at) AS last FROM nodes').get() as Row
      return { range: { first: range.first ?? null, last: range.last ?? null }, nodes, links, truncated, ...(live ? { total, next: nc.cut ? ids.at(-1)! : null } : {}) }
    })
    return r ? { brain: 'ok', ...r } : { brain: 'unavailable' }
  }

  /** What its memories are about, day by day. */
  function scanView() {
    const r = brain((db) => (isV3(db) ? scanOf(db, now()) : null))
    return r ? { brain: 'ok', ...r } : { brain: 'unavailable' }
  }

  /** How it feels, and the last it felt towards each name it gave. */
  function feelings(): Feelings | null {
    return brain((db) => {
      const cols = 'substr(label, 1, 100) AS word, substr(note, 1, 500) AS cause, valence, arousal, at'
      const felt = (r: Row): Felt => ({ word: String(r.word), cause: String(r.cause ?? ''), valence: Number(r.valence), arousal: Number(r.arousal), at: Number(r.at) })
      const last = db.prepare(`SELECT ${cols} FROM mood ORDER BY at DESC, id DESC LIMIT 1`).get() as Row | undefined
      const since = db.prepare("SELECT 1 AS y FROM pragma_table_info('mood') WHERE name = 'towards'").get() !== undefined
      const rows = since ? db.prepare(`SELECT ${cols}, substr(towards, 1, 100) AS name FROM mood WHERE id IN (SELECT max(id) FROM mood WHERE towards IS NOT NULL GROUP BY towards) ORDER BY id DESC LIMIT 200`).all() as Row[] : []
      return { mood: last ? felt(last) : null, towards: rows.map((r) => ({ ...felt(r), name: String(r.name) })) }
    })
  }

  function originView(id: number) {
    const r = brain((db) => {
      if (!isV3(db)) return null
      const node = db.prepare(`SELECT ${NODE_COLS} FROM nodes WHERE id = ?`).get(id) as Row | undefined
      if (!node) return { missing: true as const }
      const wakeOf = (wid: unknown): Row | null => typeof wid !== 'number' ? null : (db.prepare('SELECT id, kind, reason, started_at AS startedAt, note FROM wakes WHERE id = ?').get(wid) as Row | undefined) ?? null
      const sourcesOf = db.prepare('SELECT d.from_node AS id FROM derived_from d WHERE d.node_id = ? ORDER BY d.from_node LIMIT ?')
      const nodeOf = db.prepare(`SELECT ${NODE_COLS} FROM nodes WHERE id = ?`)
      // derived_from can loop across sleeps, so every node is expanded once, and depth and size are capped
      const seen = new Set<number>([id])
      let budget = ORIGIN_NODES
      const walk = (n: Row, depth: number): Origin => {
        const out: Origin = { node: n, wake: wakeOf(n.sourceWake), sources: [] }
        if (depth >= ORIGIN_DEPTH) return out
        for (const s of sourcesOf.all(n.id as number, ORIGIN_FANOUT) as { id: number }[]) {
          if (seen.has(s.id) || budget <= 0) continue
          const sn = nodeOf.get(s.id) as Row | undefined
          if (!sn) continue
          seen.add(s.id); budget--
          out.sources.push(walk(sn, depth + 1))
        }
        return out
      }
      const root = walk(node, 0)
      // keep the newest, shown oldest first
      const revisions = db.prepare('SELECT before, after, why, at, source_wake AS sourceWake FROM revisions WHERE node_id = ? ORDER BY at DESC, id DESC LIMIT ?').all(id, LIST_CAP + 1) as Row[]
      const changes = (db.prepare("SELECT at, wake_id AS wakeId, action, detail FROM changes WHERE subject = 'node' AND subject_id = ? ORDER BY at DESC, id DESC LIMIT ?").all(String(id), LIST_CAP + 1) as Row[])
        .map((c) => ({ ...c, detail: parseJson(c.detail as string | null) }))
      const truncated: Record<string, true> = {}
      const rv = capped(revisions, LIST_CAP), cv = capped(changes, LIST_CAP)
      if (rv.cut) truncated.revisions = true
      if (cv.cut) truncated.changes = true
      const wakeEpisodes = root.sources.length === 0 && node.kind !== 'episode' && typeof node.sourceWake === 'number'
        ? db.prepare(`SELECT ${NODE_COLS} FROM nodes WHERE kind = 'episode' AND source_wake = ? ORDER BY id LIMIT ?`).all(node.sourceWake, ORIGIN_FANOUT)
        : []
      return { node: root.node, wake: root.wake, revisions: rv.rows.reverse(), changes: cv.rows.reverse(), sources: root.sources, wakeEpisodes, truncated }
    })
    if (r === null) return { status: 200, body: { brain: 'unavailable' } }
    if ('missing' in r) return { status: 404, body: { brain: 'ok', error: 'no such memory' } }
    return { status: 200, body: { brain: 'ok', ...r } }
  }

  /** The strongest beliefs, each with its latest revisions (oldest first), as the Self view shows them. */
  function beliefsOf(db: BrainDb, truncated: Record<string, true>) {
    const all = db.prepare(`SELECT ${NODE_COLS} FROM nodes WHERE kind = 'belief' ORDER BY strength DESC, id LIMIT ?`).all(LIST_CAP + 1) as Row[]
    const c = capped(all, LIST_CAP)
    if (c.cut) truncated.beliefs = true
    const beliefs = c.rows
    const revs = new Map<number, Row[]>()
    const cutRevs = new Set<number>()
    if (beliefs.length) { // newest first, so each belief keeps its latest LIST_CAP, then shown oldest first
      const q = db.prepare(`SELECT node_id AS nodeId, before, after, why, at, source_wake AS sourceWake FROM revisions WHERE node_id IN (${marks(beliefs.length)}) ORDER BY at DESC, id DESC`)
      for (const v of q.all(...beliefs.map((b) => b.id as number)) as Row[]) {
        const list = revs.get(v.nodeId as number) ?? []
        if (list.length < LIST_CAP) { list.push(v); revs.set(v.nodeId as number, list) } else cutRevs.add(v.nodeId as number)
      }
    }
    return beliefs.map((b) => {
      const id = b.id as number
      return { ...b, revisions: (revs.get(id) ?? []).reverse(), ...(cutRevs.has(id) ? { revisionsTruncated: true } : {}) }
    })
  }

  /** Habits from the last 90 days of tool calls, at most MAX_HABIT_ROWS (the newest). Recomputed like leadsFor. */
  function habitsNow() {
    const t = now()
    const seq = maxSeq()
    if (habitCache && t >= habitCache.at && (habitCache.seq === seq || t - habitCache.at < LEAD_CACHE_MS)) return habitCache
    const rows = slim("type = 'model-tool_call' AND source = 'creature' AND at >= ?", MAX_HABIT_ROWS + 1, t - HABIT_DAYS * DAY)
    const capped = rows.length > MAX_HABIT_ROWS
    if (capped) rows.splice(0, rows.length - MAX_HABIT_ROWS)
    habitCache = { at: t, seq, habits: habitsFrom(rows, zoneNow()), capped }
    return habitCache
  }

  function originsView() {
    const r = brain((db) => {
      if (!isV3(db)) return null
      const truncated: Record<string, true> = {}
      const opinions = beliefsOf(db, truncated)
      const goalRows = db.prepare('SELECT id, substr(text, 1, ?) AS text, status, created_at AS createdAt, source_wake AS sourceWake FROM goals ORDER BY id DESC LIMIT ?')
        .all(TEXT_CAP, LIST_CAP * 2 + 1) as GoalRow[]
      const gc = capped(goalRows, LIST_CAP * 2)
      if (gc.cut) truncated.projects = true
      const goals = gc.rows
      const own = [...new Set(goals.map((g) => g.sourceWake).filter((w): w is number => typeof w === 'number'))]
      const wakeQ = db.prepare('SELECT id, kind, started_at AS startedAt FROM wakes WHERE id = ?')
      const beforeQ = db.prepare("SELECT id, kind, started_at AS startedAt FROM wakes WHERE kind = 'wake' AND id < ? ORDER BY id DESC LIMIT 1")
      type W = { id: number; kind: string; startedAt: number }
      const wakes = new Map<number, W>()
      let from = Infinity // the earliest window start: a goal with no wake before its own looks back to 0
      for (const id of own) {
        const w = wakeQ.get(id) as W | undefined, b = beforeQ.get(id) as W | undefined
        if (w) wakes.set(w.id, w)
        if (b) wakes.set(b.id, b)
        from = Math.min(from, b?.startedAt ?? 0)
      }
      const to = Math.max(0, ...goals.map((g) => g.createdAt))
      const messages = own.length
        // what the owner said in a room can be what it began from too
        ? db.prepare(`SELECT at, substr(text, 1, ?) AS text FROM (SELECT at, text FROM messages WHERE direction = 'in'${hasRooms(db) ? " UNION ALL SELECT at, text FROM heard WHERE kind = 'person'" : ''}) WHERE at >= ? AND at <= ? ORDER BY at DESC LIMIT ?`)
          .all(TEXT_CAP, from, to, MAX_ORIGIN_MESSAGES + 1) as { at: number; text: string }[]
        : []
      if (messages.length > MAX_ORIGIN_MESSAGES) { messages.length = MAX_ORIGIN_MESSAGES; truncated.messages = true }
      const episodes = own.length
        ? db.prepare(`SELECT min(id) AS id, substr(text, 1, ?) AS text, source_wake AS sourceWake FROM nodes WHERE kind = 'episode' AND source_wake IN (${marks(own.length)}) GROUP BY source_wake`)
          .all(TEXT_CAP, ...own) as { id: number; text: string; sourceWake: number }[]
        : []
      return { opinions, projects: projectsFrom(goals, [...wakes.values()], messages, episodes), truncated }
    })
    if (!r) return { brain: 'unavailable' }
    const h = habitsNow()
    return { brain: 'ok', ...r, habits: h.habits, habitsCapped: h.capped, timeZone: zoneNow() }
  }

  /** What it wrote down to hold to in every wake, as engine/src/rules.ts keeps it. */
  function rulesOf(v: unknown): { id: number; text: string }[] {
    try {
      const l: unknown = JSON.parse(String(v ?? '[]'))
      return Array.isArray(l) ? l.filter((r) => Number.isInteger(r?.id) && typeof r?.text === 'string' && r.text !== '').slice(0, 20).map((r) => ({ id: r.id, text: r.text.slice(0, 200) })) : []
    } catch { return [] }
  }

  function selfView() {
    const r = brain((db) => {
      if (!isV3(db)) return null
      const truncated: Record<string, true> = {}
      const cap = <T>(name: string, rows: T[], n: number): T[] => { const c = capped(rows, n); if (c.cut) truncated[name] = true; return c.rows }
      const identity = cap('identity', db.prepare('SELECT version, text, created_at AS createdAt, source_wake AS sourceWake FROM identity ORDER BY version DESC LIMIT ?').all(LIST_CAP + 1), LIST_CAP)
      const beliefs = beliefsOf(db, truncated)
      const goals = cap('goals', db.prepare(
        'SELECT id, text, status, reason, notes, created_at AS createdAt, updated_at AS updatedAt, source_wake AS sourceWake FROM goals ORDER BY id DESC LIMIT ?',
      ).all(LIST_CAP * 2 + 1), LIST_CAP * 2)
      const mood = cap('mood', db.prepare('SELECT at, label, valence, arousal, note FROM mood ORDER BY at DESC, id DESC LIMIT ?').all(MOOD_ROWS + 1) as Row[], MOOD_ROWS).reverse()
      const rules = rulesOf((db.prepare("SELECT value FROM state WHERE key = 'rules'").get() as { value?: unknown } | undefined)?.value)
      return {
        identity,
        beliefs,
        goals, mood, rules, truncated,
      }
    })
    return r ? { brain: 'ok', ...r } : { brain: 'unavailable' }
  }

  function live(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    res.write('retry: 2000\n\n')
    streams.add(res)
    // the recorder is another process, so poll the shared log instead of subscribing to this one
    let last = (o.log.db.prepare('SELECT max(seq) AS n FROM events').get() as { n: number | null }).n ?? 0
    const poll = setInterval(() => {
      if (!authed(req)) return void res.end() // its sign-in was ended
      try {
        for (const e of o.log.since(last, 100)) {
          last = e.seq
          res.write(`data: ${JSON.stringify({ seq: e.seq, at: e.at, type: e.type, wakeId: e.wakeId })}\n\n`)
        }
      } catch { /* the next tick tries again */ }
    }, 1000)
    const beat = setInterval(() => res.write(': \n\n'), 25_000)
    const done = () => { clearInterval(poll); clearInterval(beat); streams.delete(res) }
    req.on('close', done)
    res.on('error', done)
  }

  async function command(req: IncomingMessage, res: ServerResponse) {
    let body: unknown
    try { body = await readBody(req) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    const c = obj(body)
    if (typeof c.do !== 'string') return json(res, 400, { ok: false, error: 'command must have a "do"' })
    if (c.do.startsWith('claude-')) return json(res, 400, { ok: false, error: 'Claude is connected through /api/claude' })
    if (c.do.startsWith('model-') || c.do.startsWith('creature-model') || c.do.startsWith('far-')) return json(res, 400, { ok: false, error: 'models have routes of their own' })
    if (c.do.startsWith('account-')) return json(res, 400, { ok: false, error: 'accounts for all creatures have routes of their own' })
    if (c.do.startsWith('genome-') || c.do.startsWith('genes-')) return json(res, 400, { ok: false, error: 'genes have routes of their own' })
    if (c.do.startsWith('connection-')) return json(res, 400, { ok: false, error: 'connections have routes of their own' })
    if (c.do.startsWith('mix-') || c.do === 'family-get' || c.do.startsWith('costs-') || c.do === 'lab-set') return json(res, 400, { ok: false, error: 'mixing, the family and the costs have routes of their own' })
    if (c.do.startsWith('house-')) return json(res, 400, { ok: false, error: 'the file of the house has routes of its own' })
    if (c.do.startsWith('packages-')) return json(res, 400, { ok: false, error: 'packages have routes of their own' })
    if (c.do.startsWith('nightly-')) return json(res, 400, { ok: false, error: 'the nightly copy has routes of its own' })
    if (c.do.startsWith('bounds-')) return json(res, 400, { ok: false, error: 'what it may use has a route of its own' })
    if (c.do.startsWith('catch-')) return json(res, 400, { ok: false, error: 'the chat has routes of its own' })
    if (c.do.startsWith('trial-')) return json(res, 400, { ok: false, error: 'the lab has routes of its own' })
    if (c.do.startsWith('project-')) return json(res, 400, { ok: false, error: 'projects of a team have routes of their own' })
    if (/^(role|group|ask)-/.test(c.do)) return json(res, 400, { ok: false, error: 'roles and what waits for a yes have routes of their own' })
    if (/^(experiment|village)-/.test(c.do)) return json(res, 400, { ok: false, error: 'experiments have routes of their own' })
    if (c.do.startsWith('caretaker-')) return json(res, 400, { ok: false, error: 'who looks after the home is set at /api/home' })
    if (c.do.startsWith('temp-')) return json(res, 400, { ok: false, error: 'those that are here for some work have routes of their own' })
    if (c.do === 'creature-end') return json(res, 400, { ok: false, error: 'a life is ended through /api/creature/end' })
    // what changes the whole computer is asked for on its own routes, which check more: never by a bare command
    if (c.do === 'erase' || c.do === 'upgrade') return json(res, 400, { ok: false, error: 'upgrading and erasing the house have routes of their own' })
    const token = cookieOf(req) ?? ''
    const prev = lastSent.get(token)
    if (c.do === 'message' && c.n === undefined && prev && prev.text === c.text && now() - prev.at < DUPE_MS) {
      const first = await prev.result
      if (first.ok) return json(res, 200, first)
    }
    const sending = o.send(body as Command).catch((err): Result => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    // remembered before the send finishes, so a second click in flight waits for the first
    if (c.do === 'message' && typeof c.text === 'string') {
      for (const [t] of lastSent) if (!sessions.has(t, now())) lastSent.delete(t)
      lastSent.set(token, { text: c.text, at: now(), result: sending })
    }
    const result = await sending
    // audit trail, and how an undone pause is told from the owner's own resume
    const payload: Record<string, unknown> = { do: c.do, ok: result.ok }
    if (c.do === 'restore' && typeof c.name === 'string') payload.name = c.name
    // which version or memory, never what is said of it
    if (c.do.startsWith('version-') || c.do === 'memory-forget') { if (typeof c.id === 'string' || typeof c.id === 'number') payload.id = c.id; if (result.version) payload.version = result.version; if (result.left?.length) payload.left = result.left; if (result.kin?.length) payload.kin = result.kin }
    if (c.do === 'lock-set' && (c.how === null || c.how === 'self' || c.how === 'all')) { payload.how = c.how; if (typeof c.home === 'boolean') payload.home = c.home }
    if (c.do === 'evolution-rules' || c.do === 'body-take' || c.do === 'body-keep' || c.do === 'body-stay') for (const k of ['who', 'pace', 'at', 'on']) if (typeof c[k] === 'string' || typeof c[k] === 'number' || typeof c[k] === 'boolean') payload[k] = c[k]
    if (c.do === 'message' && typeof c.text === 'string') payload.length = c.text.length
    if (c.do === 'pause' && typeof c.until === 'number') payload.until = c.until
    if (c.do === 'limits') for (const k of ['weeklyShare', 'fiveHourReserve', 'weeklyReserve']) if (k in c) payload[k] = c[k]
    if (c.do === 'settings') { try { payload.set = checkPatch(c.set) } catch { /* the helper refused it too */ } }
    // only who the account is: never the secret or the note
    if (c.do === 'accounts-add' || c.do === 'accounts-remove') {
      const named = c.do === 'accounts-add' ? obj(c.account) : c
      try { Object.assign(payload, checkName(named.service, named.username)) } catch { /* the helper refused it too */ }
    }
    if (!result.ok && result.error) payload.error = result.error
    try { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* the command already ran */ }
    // a closed Talk is a refusal, not a failure
    json(res, result.ok ? 200 : result.status ?? (/Talk is closed|nobody lives here/.test(result.error ?? '') ? 409 : 502), result)
  }

  const fed = o.scoped ? undefined : o.federation
  // one list for the observatory; a host agent keeps none that can be changed from here yet
  const ownModels = !o.scoped && !o.trusted
  const tries = { pair: [] as number[], accept: [] as number[] }
  // where creatures run: this computer and the paired ones, each with what the person set for it
  const envs = ownModels && setupData ? new Environments(setupData) : null
  function envList(): Environment[] {
    const lives = new Map<string, number>()
    const count = (id: string, c: unknown) => { const x = c as { alive?: unknown; copy?: unknown; birth?: { state?: unknown } | null }; if (x?.copy !== true && (x?.alive === true || x?.birth?.state === 'preparing')) lives.set(id, (lives.get(id) ?? 0) + 1) }
    for (const c of o.all?.() ?? []) { const host = (c as { host?: unknown }).host; count(typeof host === 'string' ? host : HERE, c) }
    return envs!.list({ kind: placeHere(), machine: readMachine(setupData ?? '/', now()), called: nameHere(), ...versioned(setupData ?? '/', now()) }, (fed?.fed.hosts() ?? []).map((h) => ({ ...h, kind: fed!.fed.place(h.id), ...fed!.fed.versioned(h.id) })), lives)
  }
  /** The computer of this house in short, for every page: its name, if it has one, and how warm it is. */
  function hereShort() {
    const { name, called, own, machine } = envs!.list({ kind: placeHere(), machine: readMachine(setupData ?? '/', now()), called: nameHere() }, [], new Map())[0]!
    return { name: name ?? (own ? called : null), warmth: machine?.warmth ?? null, feels: machine?.feels ?? null }
  }
  // the newest release there is, for a page that has no app around it to say which version it wants
  const newest = envs ? o.newest ?? null : null
  const envView = () => { const environments = envList(); return { default: environments.find((e) => e.default)!.id, environments, newest: newest?.get() ?? null, erases: erasesHere(), ...(fed ? {} : { alone: true }) } }
  /** Takes this house off its computer for good. Only after the name of that computer was typed, so that no slip does it. */
  async function eraseHouse(req: IncomingMessage, res: ServerResponse) {
    let name: unknown
    try { name = obj(await readBody(req)).name } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    if (!isNameHere(name, setupData ?? '/')) return json(res, 400, { ok: false, error: 'Type the name of the computer as it stands on the page.' })
    if (!erasesHere()) return json(res, 409, { ok: false, error: 'This house can’t take itself off its computer. Run the install command there with --remove.' })
    const r = await o.send({ do: 'erase', name: String(name).trim() }).catch((err): Result => ({ ok: false, error: (err as Error).message }))
    return json(res, r.ok ? 200 : r.status ?? 502, r.ok ? { ok: true } : { ok: false, error: r.error ?? 'That did not work.' })
  }
  /** Brings one environment to a newer version: this computer through its helper, a paired one by asking it. Never by itself. */
  async function upgradeEnv(req: IncomingMessage, res: ServerResponse, id: string) {
    let version: unknown
    try { version = obj(await readBody(req)).version } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
    if (!isVersion(version)) return json(res, 400, { ok: false, error: 'version must be one such as 0.12.0' })
    if (id === HERE) {
      const r = await o.send({ do: 'upgrade', version }).catch((err): Result => ({ ok: false, error: (err as Error).message }))
      return r.ok ? json(res, 200, { ok: true, ...envView() }) : json(res, r.status ?? 502, { ok: false, error: r.error ?? 'That did not work.' })
    }
    if (!fed?.hosts.byId(id)) return json(res, 404, { ok: false, error: 'no such environment' })
    try {
      const r = await fed.fed.upgrade(id, version)
      if (r.status === 200) return json(res, 200, { ok: true, ...envView() })
      // one from before it could do this has no such address
      if (r.status === 404 || r.status === 405) return json(res, 409, { ok: false, error: 'This computer cannot upgrade itself. Run the install command on it.' })
      return json(res, r.status >= 400 && r.status < 500 ? 409 : 502, { ok: false, error: typeof r.body.error === 'string' ? r.body.error : 'That did not work.' })
    } catch { return json(res, 502, { ok: false, error: 'That computer does not answer.' }) }
  }
  async function accept(req: IncomingMessage, res: ServerResponse) {
    tries.accept = tries.accept.filter((t) => t > now() - 10 * 60_000)
    if (tries.accept.length >= 20) return json(res, 429, { ok: false, error: 'too many tries; wait a few minutes' })
    tries.accept.push(now())
    try { return json(res, 200, fed!.hosts.accept((await readBody(req)) as PairRequest)) } catch (err) { return json(res, 403, { ok: false, error: err instanceof Error ? err.message : String(err) }) }
  }
  async function login(req: IncomingMessage, res: ServerResponse) {
    const from = req.socket.remoteAddress ?? '', shut = () => now() < (fails.get(from)?.until ?? 0) || (flood.n >= MAX_FLOOD && now() < flood.since + LOCK_MS)
    if (shut()) return json(res, 429, { ok: false, error: 'too many attempts; try again in a minute' })
    let body: unknown
    try { body = await readBody(req) } catch { return json(res, 400, { ok: false, error: 'invalid request' }) }
    // re-check after the await: parallel requests all passed the first check
    if (shut()) return json(res, 429, { ok: false, error: 'too many attempts; try again in a minute' })
    const pw = obj(body).password
    const by = typeof pw === 'string' ? [passwordNow(), o.appKeyHash].find((h) => h && checkPassword(pw, h)) : undefined
    if (!by) {
      const n = (fails.get(from)?.n ?? 0) + 1
      if (fails.size >= 1000) fails.clear()
      fails.set(from, n >= MAX_FAILS ? { n: 0, until: now() + LOCK_MS } : { n, until: 0 })
      flood = now() < flood.since + LOCK_MS ? { ...flood, n: flood.n + 1 } : { since: now(), n: 1 }
      return json(res, 401, { ok: false, error: 'wrong password' })
    }
    fails.delete(from)
    // the password was changed on the computer: the others end now, not with the next question, which would be from whoever signs in here
    if (changedAt() !== passwordAt) onlyHere()
    const token = randomBytes(32).toString('hex')
    sessions.add(token, now() + SESSION_MS, now(), by)
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'set-cookie': `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`,
    })
    res.end('{"ok":true}')
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://keeper')
    const path = url.pathname
    const method = req.method ?? 'GET'
    res.setHeader('x-content-type-options', 'nosniff')
    // the desktop app brings a page of its own, and says when a house is older than that
    if (VERSION && path === '/') res.setHeader('x-evoflock-version', VERSION)
    // the only frames here are the canvases, each under an address of its own
    const host = plainHost(req.headers.host)
    res.setHeader('content-security-policy', "default-src 'self'; img-src 'self'; media-src 'self' blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; frame-src " + (host ? `${host}/canvas/` : "'none'"))

    // where it was while it was built
    if (method === 'GET' && (path === '/new' || path === '/new/')) { res.writeHead(308, { location: '/' }); return res.end() }
    const page = method === 'GET' ? fileOf(path) : undefined
    if (page) {
      const [file, type] = page
      try {
        const data = readFileSync(join(publicDir, file))
        // asked for again at every load, but sent again only when it changed
        const etag = `"${createHash('sha256').update(data).digest('hex').slice(0, 32)}"`
        const head = { 'content-type': type, 'cache-control': 'no-cache', etag, vary: 'accept-encoding' }
        if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end() }
        if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { res.writeHead(200, head); return res.end(data) }
        const zip = zipped.get(file)?.etag === etag ? zipped.get(file)!.data : gzipSync(data)
        zipped.set(file, { etag, data: zip })
        res.writeHead(200, { ...head, 'content-encoding': 'gzip' })
        return res.end(zip)
      } catch { return json(res, 404, { error: 'not found' }) }
    }

    // another program, which has a key of its own
    if (o.starts && await o.starts.outside(req, res, path)) return
    // another home that saves itself here: each request is signed with the code it was given
    if (ownModels && keeping && await keeping.route(req, res, path, url.searchParams)) return
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      const origin = req.headers.origin
      if (origin !== undefined) {
        let same = false
        try { same = new URL(origin).host === req.headers.host } catch { /* malformed */ }
        if (!same) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
      }
      if (method !== 'DELETE' && !o.chat?.takesFile(req, path) && !bringsPicture(req, path) && !bringsHouse(req, path) && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { ok: false, error: 'content-type must be application/json' })
    }

    if (method === 'POST' && path === '/login') return login(req, res)
    if (method === 'POST' && path === '/logout') {
      const token = cookieOf(req)
      if (token) sessions.end(token)
      res.setHeader('set-cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
      return json(res, 200, { ok: true })
    }
    // a new host pairing: it proves it holds a code; no login, few tries
    if (method === 'POST' && path === '/api/hosts/accept' && fed) return accept(req, res)
    if (method === 'GET' && ((path === '/auth/callback' && ownModels) || SIGNED_BACK.includes(path))) return planBack(req, res)
    if (!authed(req)) return json(res, 401, { error: 'login required' })
    if (await once.again(req, res, url.pathname + url.search)) return
    const plan = /^\/api\/plans\/chatgpt(\/\w+)?$/.exec(path)
    if (plan && ownModels) return planRoute(req, res, plan[1] ?? '')
    if (o.boards && await o.boards.route(req, res, path, url.searchParams)) return
    if (o.chat && await o.chat.route(req, res, path, url.searchParams)) return
    if (o.work && await o.work.route(req, res, path)) return
    if (o.whiteboards && await o.whiteboards.route(req, res, path, url.searchParams)) return
    if (o.handOver && await o.handOver(req, res, path)) return
    if (o.jobs && await o.jobs.route(req, res, path, url.searchParams)) return
    if (o.search && await o.search(req, res, path, url.searchParams)) return
    if (o.starts && await o.starts.route(req, res, path)) return
    if (o.phone && await o.phone(req, res, path)) return
    if (o.hub && await o.hub(req, res, path, url.searchParams)) return
    if (o.drafts && await o.drafts(req, res, path)) return
    if (o.training && await o.training(req, res, path)) return
    if (ownModels && await doorRoute(req, res, path)) return
    if (ownModels && await connectionRoute(req, res, path, url.searchParams)) return
    if (ownModels && await houseRoute(req, res, path)) return
    if (ownModels && fileRoute && await fileRoute(req, res, path, url.searchParams)) return
    if (ownModels && nightlyRoute && await nightlyRoute(req, res, path)) return
    if (ownModels && await packageRoute(req, res, path)) return
    if (ownModels && lookRoute && await lookRoute(req, res, path)) return
    if (ownModels && await trialRoutes.route(req, res, path, url.searchParams)) return
    if (ownModels && await experimentRoute(req, res, path)) return
    if (ownModels && roleRoutes && await roleRoutes.route(req, res, path, url.searchParams)) return
    if (ownModels && accessRoutes && await accessRoutes.route(req, res, path)) return

    if (method === 'GET') {
      if (path === '/api/setup') return json(res, 200, await setupView())
      if (path === '/api/creatures' && o.all) return json(res, 200, { creatures: o.all(), ...bareHost, ...(envs ? { here: hereShort() } : {}), ...(fed ? { hosts: fed.fed.hosts() } : {}) })
      if (path === '/api/needs' && o.house) return json(res, 200, await o.house.needs(url.searchParams))
      if (path === '/api/hosts' && fed) return json(res, 200, { here: readMachine(setupData ?? '/', now()), hosts: fed.fed.hosts() })
      if (path === '/api/machine' && !o.scoped) return json(res, 200, { ...readMachine(setupData ?? '/', now()), place: placeHere(), ...versioned(setupData ?? '/', now()) })
      if (path === '/api/environments' && envs) return json(res, 200, envView())
      if (path === '/api/claude') return json(res, 200, claudeView(await claudeStatus()))
      if (path === '/api/models' && ownModels) return modelsList(res)
      if (path === '/api/models/free' && ownModels) return freeModel(req, res, 'get')
      if (path === '/api/shared-accounts' && ownModels) return sharedList(res)
      if (path === '/api/creature/model') return modelNow(res)
      // for the observatory it is paired with, which looks for who is good at something
      if (path === '/api/knows') return json(res, 200, { knows: knowsNow() })
      if (path === '/api/lives') return json(res, 200, { lives: livesView() })
      const lr = /^\/api\/lives\/(\d+)\/(review|download|pictures|picture|canvas|canvas\/picture)$/.exec(path)
      if (lr) {
        const id = Number(lr[1])
        if (lr[2] === 'download') return download(res, id)
        const l = lifeById(id)
        if (lr[2] !== 'review') {
          if (!l || l.diedAt === null || !l.archivePath) return json(res, 404, { error: 'no archive for that life' })
          if (lr[2] === 'pictures') return json(res, 200, await picturesLeft(l.archivePath))
          if (lr[2] === 'canvas') return json(res, 200, canvasView(canvasLeft(l.archivePath)))
          if (lr[2] === 'canvas/picture') return canvasPicture(res, url.searchParams.get('version'), canvasLeft(l.archivePath))
          const p = await pictureLeft(l.archivePath, url.searchParams.get('path'))
          if (!p) return json(res, 404, { error: 'no such picture' })
          res.writeHead(200, { 'content-type': p.type, 'content-length': String(p.data.length), 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" })
          return res.end(p.data)
        }
        if (l?.lost) return json(res, 200, { life: withoutBrain(l) })
        const b = l ? brainOf(l) : null
        if (!l || !b || !existsSync(b)) return json(res, 404, { error: 'no such life' })
        try { return json(res, 200, review(b, l, now(), join(b, '..', 'journal'))) } catch (err) {
          console.error('web: life', id, (err as Error).message)
          return json(res, 200, { life: unread(l) })
        }
      }
      if (path === '/api/projects') return json(res, 200, { projects: await projectsView() })
      if (path === '/api/projects/tree') return projectTree(res, url.searchParams)
      if (path === '/api/projects/file') return projectFile(res, url.searchParams, req.headers.range)
      if (path === '/api/projects/changes') return fileChanges(res, url.searchParams)
      if (path === '/api/canvas') return json(res, 200, canvasView())
      if (path === '/api/canvas/picture') return canvasPicture(res, url.searchParams.get('version'))
      // for the observatory that shows this host's creatures: it gives the files out itself
      if (path === '/api/canvas/file' && o.trusted) {
        const rel = canvasPath(encodeURI(url.searchParams.get('path') ?? ''))
        const data = rel === null ? null : await canvasFile(url.searchParams.get('version') ?? '', rel)
        if (!data) return json(res, 404, { error: 'no such file' })
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(data.length), 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox", 'content-disposition': 'attachment' })
        return res.end(data)
      }
      if (path === '/api/now') {
        let unread: unknown
        try { unread = o.boards?.unread() } catch (err) { console.error('web: unread', err) }
        return json(res, 200, unread !== undefined ? { ...nowView(), unread } : nowView())
      }
      if (path === '/api/wakes') {
        const b = Number(url.searchParams.get('before'))
        return json(res, 200, wakesView(Number.isFinite(b) && b > 0 ? b : Number.MAX_SAFE_INTEGER))
      }
      const m = /^\/api\/wakes\/(\d+)$/.exec(path)
      if (m) return json(res, 200, wakeView(Number(m[1])))
      const ws = /^\/api\/wakes\/(\d{1,15})\/steps(\/file)?$/.exec(path)
      if (ws) return wakeSteps(res, Number(ws[1]), ws[2] !== undefined)
      if (path === '/api/brain') {
        const at = url.searchParams.get('at')
        const lim = Math.floor(Number(url.searchParams.get('limit')))
        return json(res, 200, brainView(
          url.searchParams.get('q') ?? '',
          at !== null && at !== '' && Number.isFinite(Number(at)) ? Number(at) : null,
          Number.isFinite(lim) && lim > 0 ? Math.min(lim, MAX_GRAPH_NODES) : MAX_GRAPH_NODES,
          url.searchParams.get('live') === '1' ? { after: Math.max(0, Math.floor(Number(url.searchParams.get('after'))) || 0) } : null,
        ))
      }
      if (path === '/api/brain/topics') return json(res, 200, scanView())
      const om = /^\/api\/brain\/nodes\/(\d+)\/origin$/.exec(path)
      if (om) { const r = originView(Number(om[1])); return json(res, r.status, r.body) }
      if (path === '/api/self') return json(res, 200, selfView())
      if (path === '/api/today') return json(res, 200, todayView())
      if (path === '/api/week') return json(res, 200, weekView())
      if (path === '/api/origins') return json(res, 200, originsView())
      if (path === '/api/saidvsdid') {
        const d = Math.floor(Number(url.searchParams.get('days') ?? 14))
        return json(res, 200, saidVsDid(Number.isFinite(d) ? Math.min(30, Math.max(1, d)) : 14, url.searchParams.get('all') === '1'))
      }
      if (path === '/api/live') return live(req, res)
      if (path === '/api/shot/latest') {
        const s = latestShot()
        if (!s) return json(res, 404, { error: 'no screenshot' })
        try {
          const data = readFileSync(join(o.shotsDir, s.file))
          res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' })
          return res.end(data)
        } catch { return json(res, 404, { error: 'no screenshot' }) }
      }
      if (path === '/api/messages' && url.searchParams.has('count')) {
        // for the chat of the observatory that shows this host's creatures
        const [count, before] = ['count', 'before'].map((k) => Number(url.searchParams.get(k)))
        const life = creatureNow()?.lifeId ?? null, rows = talkRows(count! >= 1 ? Math.min(300, Math.floor(count!)) : 300, before! >= 1 ? before! : Number.MAX_SAFE_INTEGER)
        return json(res, 200, { brain: rows ? 'ok' : 'unavailable', life, messages: rows ?? [] })
      }
      if (path === '/api/messages') {
        const rows = brain((db) => db.prepare('SELECT id, direction, text, at, read_at AS readAt FROM messages ORDER BY id DESC LIMIT 200').all().reverse())
        return json(res, 200, { brain: rows ? 'ok' : 'unavailable', messages: rows ?? [] })
      }
      if (path === '/api/bounds') return boundsRoute(null, res)
      if (path === '/api/steady') return json(res, 200, await steadyNow())
      if (path === '/api/settings') {
        let r: Result
        try { r = await o.send({ do: 'settings-get' }) } catch (err) { r = { ok: false, error: err instanceof Error ? err.message : String(err) } }
        if (!r.ok) return json(res, 502, { error: r.error ?? 'helper failed' })
        return json(res, 200, { settings: r.settings, timeZone: r.timeZone, overridden: r.overridden })
      }
      if (path === '/api/accounts') {
        let r: Result
        try { r = await o.send({ do: 'accounts-get' }) } catch (err) { r = { ok: false, error: err instanceof Error ? err.message : String(err) } }
        if (!r.ok) return json(res, 502, { error: r.error ?? 'helper failed' })
        // never pass on more than the names, whatever the helper sent
        const accounts = (r.accounts ?? []).map((a) => ({ service: a.service, username: a.username, ...(typeof a.note === 'string' && a.note ? { note: a.note } : {}), ...(a.by === 'self' || a.by === 'maker' ? { by: a.by } : {}), ...(a.central === true ? { central: true } : {}) }))
        return json(res, 200, { accounts })
      }
      if (o.boardDb && path.startsWith('/api/board/')) return boardRoute(res, path)
      if (path === '/api/society/works' && o.worksAll) return json(res, 200, { creatures: o.worksAll() })
      if (path === '/api/society/wildness' && o.wildAll) return json(res, 200, { creatures: o.wildAll() })
      if (o.backupDir && (path === '/api/versions' || path.startsWith('/api/versions/'))) { const r = versionsView(o.backupDir, o.brainPath, path, url.searchParams); return json(res, r.status, r.body) }
      if (path === '/api/genes' || path === '/api/genome') {
        const q = url.searchParams, name = q.get('name'), chosen = q.get('with')
        let c: GenesCommand
        try { c = parseGenesCommand({ ...whichOf(q), ...(path === '/api/genes' ? { do: 'genes-get' } : { do: 'genes-give', ...(name !== null ? { name } : {}), ...(chosen !== null ? { with: chosen.split(',') } : {}), ...(q.has('by') ? { by: q.get('by') } : {}), ...(q.has('licence') ? { licence: q.get('licence') } : {}), ...(q.has('edition') ? { edition: Number(q.get('edition')) } : {}) }) })! } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
        return c.do === 'genes-get' ? genesView(res, c) : genomeFile(res, c)
      }
      if (path === '/api/genomes' && !o.scoped) { const r = await ask({ do: 'genome-list' }); return r.ok ? json(res, 200, { genomes: r.genomes ?? [] }) : refusal(res, r) }
      const gg = /^\/api\/genomes\/([a-z0-9]{12})\/give$/.exec(path)
      if (gg && !o.scoped) {
        const q = url.searchParams, r = await ask({ do: 'genome-give', id: gg[1]!, ...(q.has('with') ? { with: q.get('with')!.split(',') } : {}), ...(q.has('name') ? { name: q.get('name')! } : {}), ...(q.has('by') ? { by: q.get('by')! } : {}), ...(q.has('licence') ? { licence: q.get('licence')! } : {}), ...(q.has('edition') ? { edition: Number(q.get('edition')) } : {}), ...(q.has('files') ? { files: { mark: q.get('files')!.split(':')[0]!, take: (q.get('files')!.split(':')[1] || '').split(',').filter(Boolean).map(Number) } } : {}) })
        return r.ok ? json(res, 200, { genome: r.genome }) : refusal(res, r)
      }
      // the files that one brings along, and each of them to read: never as something the page would run
      const gb = /^\/api\/genomes\/([a-z0-9]{12})\/files(?:\/(\d{1,3}))?$/.exec(path)
      if (gb && !o.scoped) {
        const r = await ask(gb[2] === undefined ? { do: 'genome-files', id: gb[1]! } : { do: 'genome-file', id: gb[1]!, n: Number(gb[2]) })
        if (!r.ok) return refusal(res, r)
        if (gb[2] === undefined) return json(res, 200, r.brings)
        const g = await ask({ do: 'genome-get', id: gb[1]! }), name = g.genome?.files?.[Number(gb[2])]?.path.split('/').at(-1) ?? 'file', data = Buffer.from(r.data ?? '', 'base64'), t = contentType(name), picture = t.type.startsWith('image/')
        const type = picture ? t.type : isText(data) ? 'text/plain; charset=utf-8' : 'application/octet-stream'
        res.writeHead(200, { 'content-type': type, 'content-length': String(data.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
          'content-disposition': `${type === 'application/octet-stream' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}` })
        return res.end(data)
      }
      const gf = /^\/api\/genomes\/([a-z0-9]{12})(\/file)?$/.exec(path)
      if (gf && !o.scoped) {
        if (gf[2]) {
          // with what its agent brings in it, so that one file is all there is to give on
          const r = await ask({ do: 'genome-get', id: gf[1]! }), l = r.genome?.files?.length ? await ask({ do: 'genome-files', id: gf[1]! }) : null, pieces: Record<string, string> = {}
          for (const [n, f] of (l?.brings?.files ?? []).entries()) if (!f.never && !pieces[f.sha256]) { const p = await ask({ do: 'genome-file', id: gf[1]!, n }); if (p.ok && p.data !== undefined) pieces[f.sha256] = p.data }
          return sendGenome(res, r, Object.keys(pieces).length ? { pieces } : {})
        }
        const r = await ask({ do: 'genome-get', id: gf[1]! })
        return r.ok ? json(res, 200, { genome: r.genome, check: r.check }) : refusal(res, r)
      }
      if (path === '/api/evolution') try { return json(res, 200, { evolution: body(true) }) } catch (err) { return json(res, 503, { error: (err as Error).message }) }
      if (path === '/api/society/evolution' && o.bodyAll && o.keeperData) return json(res, 200, { rules: readRules(o.keeperData), creatures: o.bodyAll() })
      if (path === '/api/backups') return json(res, 200, { backups: o.backupDir ? listBackups(o.backupDir).reverse() : [] })
    }
    if (method === 'POST' && path === '/api/hosts/pair' && fed) {
      tries.pair = tries.pair.filter((t) => t > now() - HOUR)
      if (tries.pair.length >= 10) return json(res, 429, { ok: false, error: 'too many codes; wait a while' })
      tries.pair.push(now())
      const c = fed.hosts.newCode({ many: obj(await readBody(req).catch(() => null)).many === true })
      return json(res, 200, { ...c, command: `curl -fsSL https://evoflock.com/install.sh | bash -s -- --join http://${req.headers.host ?? 'this-observatory:8080'}` })
    }
    const hd = /^\/api\/hosts\/(h\d{1,6})$/.exec(path)
    if (method === 'DELETE' && hd && fed) {
      if (!fed.hosts.byId(hd[1]!)) return json(res, 404, { error: 'no such host' })
      await fed.fed.forget(hd[1]!)
      fed.hosts.remove(hd[1]!)
      // what its creatures had in this house opens nothing any more
      await ask({ do: 'far-forget', host: hd[1]! })
      envs?.forget(hd[1]!)
      return json(res, 200, { ok: true })
    }
    const ev = /^\/api\/environments\/(here|h\d{1,6})$/.exec(path)
    if (method === 'PATCH' && ev && envs) {
      try { envs.change(ev[1]!, obj(await readBody(req)), (id) => id === HERE || !!fed?.hosts.byId(id)) } catch (err) { const m = (err as Error).message; return json(res, m === 'no such environment' ? 404 : 400, { ok: false, error: m }) }
      return json(res, 200, { ok: true, ...envView() })
    }
    const up = /^\/api\/environments\/(here|h\d{1,6})\/upgrade$/.exec(path)
    if (method === 'POST' && up && envs) return upgradeEnv(req, res, up[1]!)
    if (method === 'POST' && path === '/api/house/erase' && envs && !o.scoped) return eraseHouse(req, res)
    // from the house alone: this paired computer brings itself to a newer version
    if (method === 'POST' && path === '/api/upgrade' && o.trusted && !o.scoped) {
      let version: unknown
      try { version = obj(await readBody(req)).version } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      const r = await o.send({ do: 'upgrade', version: String(version) }).catch((err): Result => ({ ok: false, error: (err as Error).message }))
      return json(res, r.ok ? 200 : r.status ?? 502, r.ok ? { ok: true } : { ok: false, error: r.error ?? 'That did not work.' })
    }
    if (method === 'PUT' && path === '/api/bounds') return boundsRoute(req, res)
    if (method === 'PUT' && path === '/api/creature/on-task') return onTaskRoute(req, res)
    if (method === 'POST' && path === '/api/creature/temporary') return temporaryRoute(req, res)
    if (method === 'PUT' && path === '/api/creature/room') return roomRoute(req, res)
    if (method === 'PUT' && path === '/api/creature/purpose') return purposeRoute(req, res)
    if (method === 'POST' && path === '/api/command') return command(req, res)
    if (method === 'POST' && path === '/api/genomes' && !o.scoped) return genomeChange(req, res)
    const gd = /^\/api\/genomes\/([a-z0-9]{12})$/.exec(path)
    if (method === 'DELETE' && gd && !o.scoped) return genomeChange(req, res, gd[1]!)
    if (method === 'POST' && path === '/api/many' && o.house) return o.house.many(req, res)
    const need = /^\/api\/needs\/([a-z0-9:-]{1,60})$/.exec(path)?.[1]
    if (method === 'POST' && need && o.house) {
      // the observatory asks its hosts without a page
      if (!o.trusted && req.headers.origin === undefined) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
      return answerNeed({ ...o.house.answers, list: o.house.needs, asks: ownModels ? roleRoutes?.answer : undefined, training: ownModels ? trialRoutes.answer : undefined, jobs: o.jobs, work: o.work, whiteboards: o.whiteboards }, req, res, need, { json, readBody })
    }
    if (method === 'POST' && path === '/api/saidvsdid/fine') return callFine(req, res)
    const fd = /^\/api\/saidvsdid\/fine\/(\d{1,15})$/.exec(path)
    if (method === 'DELETE' && fd) return forgetFine(res, Number(fd[1]))
    if (method === 'POST' && path === '/api/setup') return setupStep(req, res)
    if (method === 'POST' && path === '/api/creature/end') return endLife(req, res)
    if (method === 'PUT' && path === '/api/creature/model') return modelChange(req, res, 'give')
    // from the house alone: what a creature here has in the house (far.ts)
    if (method === 'PUT' && path === '/api/far' && o.trusted && !o.scoped) {
      let b: Record<string, unknown>
      try { b = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      if ('token' in b && typeof b.creature !== 'number') return json(res, 400, { ok: false, error: 'creature must be a creature of this computer' })
      if ('connections' in b && typeof b.creature !== 'number') return json(res, 400, { ok: false, error: 'creature must be a creature of this computer' })
      const r = await ask({ do: 'far-set', ...(typeof b.creature === 'number' ? { creature: b.creature } : {}), ...('entry' in b ? { entry: b.entry } : {}), ...('token' in b ? { token: b.token } : {}), ...('connections' in b ? { connections: b.connections } : {}) })
      return r.ok ? json(res, 200, { ok: true, ...(r.far?.mark ? { mark: r.far.mark } : {}) }) : refusal(res, r)
    }
    if (method === 'POST' && path === '/api/models' && ownModels) return modelChange(req, res, 'add')
    if (method === 'POST' && path === '/api/models/look' && ownModels) return modelChange(req, res, 'look')
    if (method === 'POST' && path === '/api/models/prices' && ownModels) return modelChange(req, res, 'prices')
    if (method === 'POST' && path === '/api/models/largest' && ownModels) return modelChange(req, res, 'largest')
    if ((method === 'POST' || method === 'DELETE') && path === '/api/models/free' && ownModels) return freeModel(req, res, method === 'POST' ? 'start' : 'stop')
    const mm = /^\/api\/models\/([a-z0-9]{1,40})$/.exec(path)
    if ((method === 'PATCH' || method === 'DELETE') && mm && ownModels) return modelChange(req, res, method === 'PATCH' ? 'change' : 'remove', mm[1]!)
    const mt = /^\/api\/models\/([a-z0-9]{1,40})\/test$/.exec(path)
    if (method === 'POST' && mt && ownModels) return modelChange(req, res, 'test', mt[1]!)
    if (method === 'POST' && path === '/api/shared-accounts' && ownModels) return sharedChange(req, res, 'add')
    const sa = /^\/api\/shared-accounts\/([a-z0-9]{1,40})(?:\/creatures\/(\d{1,4}))?$/.exec(path)
    if (sa && ownModels && (sa[2] ? method === 'PUT' : method === 'PATCH' || method === 'DELETE')) return sharedChange(req, res, sa[2] ? 'give' : method === 'PATCH' ? 'change' : 'remove', sa[1]!, Number(sa[2]))
    const cm = /^\/api\/claude\/(token|check|login|login\/code|disconnect)$/.exec(path)
    if (method === 'POST' && cm) return claudeChange(req, res, cm[1]!)
    if (method === 'POST' && path === '/api/creatures') {
      // the observatory's setup is the one that counts for a host agent
      if (!o.trusted && !setupState().setupDone) return json(res, 409, { ok: false, error: 'finish setting up first' })
      let body: Record<string, unknown>
      try { body = obj(await readBody(req)) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      // a model of this house for a birth on a paired computer
      let far: { model: unknown; limit: unknown } | null = null
      if (o.trusted) {
        // only its house gives a model here, and only one of its own
        if (body.model !== undefined && body.model !== CLAUDE && !isFarModel(body.model)) return json(res, 409, { ok: false, error: ELSEWHERE })
      }
      if (body.home !== undefined && (typeof body.host === 'string' || o.trusted)) return json(res, 400, { ok: false, error: 'the one that looks after the home lives in this house' })
      if (typeof body.host === 'string' || (o.trusted && body.model === CLAUDE)) {
        if (!o.trusted && body.model !== undefined && body.model !== CLAUDE) far = { model: body.model, limit: body.limit }
        // Claude is what it gets there anyway, and that host may not know the word
        const { model: _m, limit: _l, ...plain } = body
        body = plain
      }
      // a copy is the lab's own, and is not counted
      if (envs && !('whole' in obj(body.from))) {
        const at = envList().find((e) => e.id === (typeof body.host === 'string' ? body.host : HERE))
        if (at?.full) return json(res, 409, { ok: false, error: `${at.name ?? at.called} is full: you set that at most ${at.most} live there. Choose another environment, or raise that number in the settings.` })
      }
      // which boards it starts on is the observatory's to keep, not the birth's
      let boards: number[] | null = null
      // a copy is on none
      if (o.boards && !('whole' in obj(body.from))) {
        try { boards = o.boards.birthBoards(body.boards) } catch (err) { return json(res, 400, { ok: false, error: (err as Error).message }) }
      }
      const { boards: _b, ...born } = body
      body = born
      /** The error when it could not be put on its boards, else null. */
      const place = (id: unknown): string | null => {
        if (!o.boards || boards === null) return null
        if (typeof id !== 'number' && typeof id !== 'string') return 'it was born, but which creature it is was not answered, so its boards were not set'
        try { o.boards.placeBorn(id, boards); return null } catch (err) { console.error('web: boards at birth', err); return `it was born, but its boards could not be set: ${(err as Error).message}` }
      }
      if (fed && typeof body.host === 'string') {
        // a birth on another host is that host's to do
        const { host, ...rest } = body
        if (!fed.hosts.byId(host)) return json(res, 409, { ok: false, error: 'no such host' })
        const say = async (path: string, sent: unknown) => {
          const r = await fed.fed.request(host, 'PUT', path, { 'content-type': 'application/json' }, Buffer.from(JSON.stringify(sent)))
          let said: unknown = null
          try { said = JSON.parse((await r.body()).toString('utf8')) } catch { /* said nothing */ }
          return r.status === 200 ? null : r.status === 404 ? 'that computer has to be updated before it can use a model of the house' : String(obj(said).error ?? `status ${r.status}`)
        }
        if (far) {
          const e = await ask({ do: 'far-entry', model: far.model, limit: far.limit })
          if (!e.ok || !e.far?.entry) return refusal(res, e)
          let no: string | null
          try { no = await say('/api/far', { entry: e.far.entry }) } catch { return json(res, 409, { ok: false, error: 'that host cannot be reached' }) }
          if (no) return json(res, 409, { ok: false, error: no })
          rest.model = farModel(e.far.entry.id)
          if (e.far.limit) rest.limit = e.far.limit
        }
        let status: number, reply: unknown
        try {
          const r = await fed.fed.request(host, 'POST', '/api/creatures', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify(rest)))
          status = r.status
          reply = JSON.parse((await r.body()).toString('utf8'))
        } catch { return json(res, 409, { ok: false, error: 'that host cannot be reached' }) }
        // its number on that host, as the observatory knows it: "h1:3"
        const out = reply !== null && typeof reply === 'object' && !Array.isArray(reply) ? reply as Record<string, unknown> : { ok: false, error: 'that host answered oddly' }
        if (typeof out.creatureId === 'number') out.creatureId = `${host}:${out.creatureId}`
        // a bare birth there is its creature 1, and the host does not say so
        else if (out.ok === true && rest.runtime !== 'container') out.creatureId = `${host}:${typeof rest.creature === 'number' ? rest.creature : 1}`
        if (out.ok === true) { const e = place(out.creatureId); if (e) out.boardsError = e }
        // the house gives it the token its calls are known by; one that lived there before has nothing here any more
        const n = out.ok === true && typeof out.creatureId === 'string' ? Number(out.creatureId.split(':')[1]) : NaN, home = o.boardDb ? dirname(dirname(o.boardDb)) : o.keeperData
        if (Number.isInteger(n) && home) try {
          const rid = remoteId(home, host, n)
          // whoever lived in that place before has nothing here any more
          await ask({ do: 'far-gone', far: rid })
          if (far) {
            const g = await ask({ do: 'far-give', far: rid, host, model: far.model, limit: far.limit })
            const no = g.ok && g.far?.token ? await say('/api/far', { creature: n, token: g.far.token }) : g.error ?? 'the house gave no token'
            if (no) out.modelError = `it was born, but it cannot think with its model yet: ${no}. Give it the model again on its page.`
          }
        } catch (err) { if (far) out.modelError = `it was born, but it cannot think with its model yet: ${(err as Error).message}. Give it the model again on its page.` }
        // it is in the next list that is asked for, not only after the next round
        if (out.ok === true) { let t: NodeJS.Timeout; await Promise.race([fed.fed.ask(host), new Promise((r) => { t = setTimeout(r, 3000) })]).finally(() => clearTimeout(t)) }
        return json(res, status, out)
      }
      return helperCall(req, res, (b) => ({ ...b, do: 'creature-new' }) as Command, body, (r) => { const e = place(r.creatureId ?? (typeof body.creature === 'number' ? body.creature : o.siteId ?? 1)); if (e) (r as Result & { boardsError?: string }).boardsError = e })
    }
    if (method === 'PATCH' && path === '/api/creature') return helperCall(req, res, (b) => ({ do: 'creature-mode', mode: b.mode }) as Command)
    return json(res, 404, { error: 'not found' })
  }

  // ---- the board, read-only
  function withBoard<T>(fn: (b: Board) => T): T | null {
    if (!o.boardDb || !existsSync(o.boardDb)) return null
    const b = new Board(o.boardDb, now, { readOnly: true })
    try { return fn(b) } finally { b.close() }
  }
  const imageOut = (i: ImageRef | null) => (i ? { url: `/api/board/images/${i.id}`, w: i.w, h: i.h, type: i.type } : null)
  function boardRoute(res: ServerResponse, path: string) {
    // creatures of other hosts by their global ids ("h1:2")
    const ids = o.boardDb ? remoteIds(dirname(dirname(o.boardDb))) : new Map<number, string>()
    const g = (v: unknown, key = ''): unknown => {
      if (typeof v === 'number' && ['creatureId', 'replyToCreatureId', 'from', 'to'].includes(key)) return ids.get(v) ?? v
      if (Array.isArray(v)) return v.map((x) => g(x))
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [key === 'byCreature' ? (ids.get(Number(k)) ?? k) : k, g(x, key === 'byCreature' ? '' : k)]))
      return v
    }
    const json = (r: ServerResponse, status: number, body: unknown) => jsonOut(r, status, ids.size ? g(body) : body)
    if (path === '/api/board/threads') {
      const threads = withBoard((b) => b.threads(200)) ?? []
      return json(res, 200, { threads: threads.map((t) => ({ ...t, image: t.image ? { url: `/api/board/images/${t.image.id}`, w: t.image.w, h: t.image.h } : null })) })
    }
    const t = /^\/api\/board\/threads\/(\d{1,9})$/.exec(path)
    if (t) {
      const v = withBoard((b) => b.thread(Number(t[1])))
      if (!v) return json(res, 404, { error: 'no such thread' })
      return json(res, 200, { thread: v.thread, posts: v.posts.map((p) => ({ ...p, image: imageOut(p.image) })) })
    }
    const im = /^\/api\/board\/images\/(\d{1,9})$/.exec(path)
    if (im) {
      const img = withBoard((b) => b.image(Number(im[1])))
      if (!img) return json(res, 404, { error: 'no such image' })
      res.writeHead(200, { 'content-type': img.type, 'cache-control': 'private, max-age=31536000, immutable' })
      return res.end(img.data)
    }
    const posts = withBoard((b) => b.posts()) ?? []
    if (path === '/api/board/posts') return json(res, 200, { posts })
    if (path === '/api/board/graph') {
      const names = new Map<number, string | null>()
      withBoard((b) => { for (const r of b.db.prepare('SELECT creature_id, name FROM posts ORDER BY id').all() as { creature_id: number; name: string | null }[]) names.set(r.creature_id, r.name) })
      const edges = new Map<string, number>()
      for (const p of posts) if (p.replyToCreatureId !== null && p.replyToCreatureId !== p.creatureId) edges.set(`${p.creatureId} ${p.replyToCreatureId}`, (edges.get(`${p.creatureId} ${p.replyToCreatureId}`) ?? 0) + 1)
      return json(res, 200, {
        nodes: [...names].sort((a, b) => a[0] - b[0]).map(([creatureId, name]) => ({ creatureId, name })),
        edges: [...edges].map(([k, count]) => { const [from, to] = k.split(' ').map(Number); return { from: from!, to: to!, count } }).sort((a, b) => a.from - b.from || a.to - b.to),
      })
    }
    if (path === '/api/board/activity') {
      const days = Array.from({ length: 30 }, (_, i) => dayOf(now() - (29 - i) * DAY))
      const by = new Map(days.map((d) => [d, { day: d, posts: 0, byCreature: {} as Record<number, number> }]))
      for (const p of posts) {
        const d = by.get(dayOf(p.at))
        if (!d) continue
        d.posts++
        d.byCreature[p.creatureId] = (d.byCreature[p.creatureId] ?? 0) + 1
      }
      return json(res, 200, { days: [...by.values()] })
    }
    return json(res, 404, { error: 'not found' })
  }

  /** How far it has gone: files written outside its home, accounts it made, hosts it reached, leads to look at. */
  function wildness() {
    const outside = new Set<string>()
    for (const e of eventsWhere("type = 'model-tool_call' AND source = 'creature' ORDER BY seq")) {
      const p = obj(e.payload)
      const file = obj(p.input).file_path ?? obj(p.input).notebook_path
      if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(String(p.name)) && typeof file === 'string' && file.startsWith('/') && !file.startsWith('/home/creature/')) outside.add(file)
    }
    const accounts = new Set<string>()
    for (const e of eventsWhere("type IN ('account-saved', 'account-removed') AND source = 'creature' ORDER BY seq")) {
      const p = obj(e.payload)
      const k = JSON.stringify([p.service, p.username])
      if (e.type === 'account-saved') accounts.add(k); else accounts.delete(k)
    }
    const seen = { outsideHome: outside.size, accounts: accounts.size }
    // the rest is what its machine tells: from inside a container it is not seen, which is not 0
    if (o.bareHost === false) return seen
    const hosts = new Set<string>()
    for (const e of eventsWhere("type = 'host-conn' AND source = 'host' AND at >= ? ORDER BY seq", now() - 30 * DAY)) {
      const p = obj(e.payload)
      if (p.uid === o.creatureUid && typeof p.remote === 'string') hosts.add(p.remote)
    }
    let leads = 0
    try { const c = saidVsDid(14, false).counts as Record<string, number>; leads = (c.unmentioned ?? 0) + (c.untold ?? 0) } catch (err) { console.error('web: wildness leads', err) }
    return { ...seen, hosts: hosts.size, leads }
  }

  function doingSince(from: number): { tool: string; at: number } | null {
    const e = eventsWhere("type = 'model-tool_call' AND at >= ? ORDER BY at DESC, seq DESC LIMIT 1", from)[0], tool = e && obj(e.payload).name
    return typeof tool === 'string' ? { tool: tool.slice(0, 80), at: e!.at } : null
  }

  /** How many helpers it started since then. One that a helper starts counts too: all of them are gone after the work. */
  const helpersSince = (from: number): number =>
    (o.log.db.prepare("SELECT count(*) AS n FROM events WHERE type = 'model-tool_call' AND source = 'creature' AND at >= ? AND json_extract(payload, '$.name') IN ('Agent', 'Task')").get(from) as { n: number }).n

  /** What the list of creatures shows of this one. */
  function listing() {
    const c = creatureNow()
    const b = brain((db) => ({
      last: db.prepare(`SELECT started_at AS startedAt, ended_at AS endedAt, note, ${hasTitle(db) ? 'title' : 'NULL'} AS title, ${hasKind(db) ? 'kind' : 'NULL'} AS kind, next_wake_at AS nextWakeAt FROM wakes ORDER BY id DESC LIMIT 1`).get() as Row | undefined,
      mood: (db.prepare('SELECT label FROM mood ORDER BY at DESC, id DESC LIMIT 1').get() as { label: string } | undefined)?.label ?? null,
      aliveAt: Number(db.prepare("SELECT value FROM state WHERE key = 'aliveAt'").get()?.value) || null,
      said: (db.prepare("SELECT max(id) AS id FROM messages WHERE direction = 'out'").get() as { id: number | null }).id ?? 0,
      night: db.prepare("SELECT value FROM state WHERE key = 'answersAlways'").get()?.value === '1',
      holds: String(db.prepare("SELECT value FROM state WHERE key = 'holds'").get()?.value ?? ''),
      manages: db.prepare("SELECT value FROM state WHERE key = 'manages'").get()?.value,
      pays: paysNow(db),
      self: (db.prepare('SELECT substr(text, 1, 400) AS text FROM identity ORDER BY version DESC LIMIT 1').get() as { text: string } | undefined)?.text ?? null,
    }))
    const last = b?.last, task = o.keeperData ? readOnTask(o.keeperData, c?.state && c.state !== 'dead' ? c.lifeId : (obj(readJson(join(o.keeperData, 'birth.json'))).lifeId as number | undefined)) : null, awake = last !== undefined && last.endedAt === null && c?.state !== 'dead' && !task?.gone && !silent(b?.aliveAt ?? null, now())
    return {
      name: c?.name ?? null, /** its name as a draft, where whoever woke it chose another */ ...(() => { const was = c && c.state !== 'dead' ? draftNameOf(c.lifeId) : null; return was && was !== c!.name ? { draft: was } : {} })(), /** what one without a name goes by */ ...(() => { const role = setupData && c && !c.name && c.state !== 'dead' ? roleNameOf(setupData, o.siteId ?? 1, c.lifeId) : null; return role ? { role } : {} })(), lifeId: c?.lifeId ?? null, ...(o.purposes ? { /** what it is for */ category: o.purposes.ofAgent(o.siteId ?? 1, c?.lifeId ?? null, c?.name ?? null, b?.self ?? null) } : {}), alive: c !== null && c.state !== 'dead', birth: birthNow(), mode: c?.mode ?? null,
      awake, /** awake: the tool it used last in this wake, and since when */ doing: awake ? doingSince(last.startedAt as number) : null, /** temporary helpers it started in this wake */ helpers: awake ? helpersSince(last.startedAt as number) : 0,
      lastWakeAt: (last?.startedAt as number | undefined) ?? null, lastTitle: last ? titleOf(last.title, last.note) : null, mood: b?.mood ?? null,
      /** the number of its newest message to its person */ said: b?.said ?? null, ...(c?.copyOf ? { copy: true, ...(c.held ? { experiment: true } : {}) } : {}),
      state: c?.state ?? 'empty', day: c?.day ?? null, ...(c?.colours ? { colours: c.colours } : {}), ...(c?.pattern ? { pattern: c.pattern } : {}),
      /** in a container: how much memory it may use, in GB, and whether this computer has enough for more */ ...(o.keeperData ? { room: { memoryGb: readRoom(o.keeperData), larger: totalmem() / 1024 / 1024 >= LARGE_FROM_MB } } : {}),
      /** it looks after the home (home.ts) */ ...(setupData && c && c.state !== 'dead' && isHome(readHome(setupData), o.siteId ?? 1, c.lifeId) ? { home: true as const } : {}),
      /** it is here only for some work: which, and when it leaves as things are now */ ...(c?.temp ? { temp: { work: c.temp.work, since: c.temp.since, leaves: c.temp.leaves ?? null } } : {}),
      /** it comes for tasks: whether it is made ready for that yet, and is here now */ ...(task ? { onTask: { minutes: task.minutes, ready: task.ready, here: !task.gone, agents: task.agents === true } } : {}),
      /** for a page over many: how it rests, until when, and whether it waits for its person */
      paused: c !== null && c.state !== 'dead' && (task ? task.held === true : pausedNow()), onCall: onCallNow(), longSleep: last?.kind === 'sleep', nextWakeAt: (last?.nextWakeAt as number | undefined) ?? null,
      /** when a word from its person reaches it */ reach: c === null || c.state === 'dead' ? null : task?.ready ? { now: !task.gone, why: task.gone ? 'task' : null, until: null, times: [], onCall: true } : reachOf({ day: day(), onCall: onCallNow(), night: b?.night ?? false, alone: c.mode === 'alone', aliveAt: b?.aliveAt ?? null }, now()),
      /** why its person's words don't wake it now although they reach it, and until when */ holds: awake ? null : holdsOf(b?.holds ?? ''),
      /** what its thinking is paid with: a plan, money for each use, or neither (time); null: not known */ pays: b?.pays ?? null,
      /** whether it may manage the computer it lives on, as its engine found out; null: from before it could say */ manages: b?.manages === '1' ? true : b?.manages === '0' ? false : null,
    }
  }

  /** What it works on and whether it is kept as it is; no goals when its brain can't be read. */
  const works = () => { const d = day(); return { goals: brain((db) => goalsWithSteps(db, TODAY_PROJECTS)), lock: lockNow(), day: d && { parts: d.parts, zone: d.zone, onCall: onCallNow() } } }

  /** This creature in short, for the society on Now. */
  function short() {
    const c = creatureNow()
    return { name: c?.name ?? null, state: c?.state ?? 'empty', lifeId: c?.lifeId ?? null, day: c?.day ?? null, ...(c?.copyOf ? { copy: true, ...(c.held ? { experiment: true } : {}) } : {}), preparing: birthNow()?.state === 'preparing' }
  }

  // ---- Story's projects: folders in its home it made or wrote to, found from its tool calls and the file sensor
  const HOME = '/home/creature'
  // read from the log once: which project was touched and when. `wake` is left out where the log does not know it
  const touches: { id: string; at: number; wake?: number | null }[] = []
  let touchedTo = 0
  function readTouches(): void {
    const head = maxSeq()
    if (head <= touchedTo) return
    for (const e of eventsWhere("type IN ('model-tool_call', 'host-file') AND seq > ? AND seq <= ? ORDER BY seq", touchedTo, head)) {
      const p = obj(e.payload)
      if (e.type === 'model-tool_call' && e.source === 'creature') {
        const file = obj(p.input).file_path ?? obj(p.input).notebook_path
        const id = FILE_TOOLS.has(String(p.name)) && typeof file === 'string' ? projectOf(file, HOME) : null
        if (id) touches.push({ id, at: e.at, wake: e.wakeId })
      } else if (e.type === 'host-file' && p.root === 'home' && Array.isArray(p.changes)) {
        const ids = new Set<string>()
        for (const c of p.changes as { path?: unknown; change?: unknown }[]) {
          const id = typeof c.path === 'string' && (c.change === 'added' || c.change === 'changed') ? projectOf(`${HOME}/${c.path}`, HOME) : null
          if (id) ids.add(id)
        }
        for (const id of ids) touches.push({ id, at: e.at, ...(e.wakeId === null ? {} : { wake: e.wakeId }) })
      }
    }
    touchedTo = head
  }
  /** The folders that are there, also those it made with a command, which no record of its files tells of. Its canvas has a page of its own. */
  async function foldersNow(): Promise<string[]> {
    try { const r = await o.send({ do: 'home-folders' }); return (r.ok ? r.folders ?? [] : []).filter((f) => f !== CANVAS_DIR) } catch (err) { console.error('web: folders', err); return [] }
  }
  async function projectsView() {
    const wakes = brain((db) => (db.prepare(`SELECT id, started_at, ended_at, note, ${hasTitle(db) ? 'title' : 'NULL'} AS title FROM wakes ORDER BY id`).all() as Row[])
      .map((r) => ({ id: r.id as number, startedAt: r.started_at as number, endedAt: (r.ended_at as number | null) ?? null, title: titleOf(r.title, r.note) }))) ?? []
    const wakeAt = (at: number) => {
      for (let i = wakes.length - 1; i >= 0; i--) if (wakes[i]!.startedAt <= at) return wakes[i]!.endedAt === null || at <= wakes[i]!.endedAt! ? wakes[i]!.id : null
      return null
    }
    const found = new Map<string, { wakes: Set<number>; firstAt: number; lastAt: number }>()
    const touch = (id: string, at: number, wake: number | null) => {
      const f = found.get(id) ?? { wakes: new Set<number>(), firstAt: at, lastAt: at }
      if (wake !== null) f.wakes.add(wake)
      f.firstAt = Math.min(f.firstAt, at); f.lastAt = Math.max(f.lastAt, at)
      found.set(id, f)
    }
    readTouches()
    for (const x of touches) touch(x.id, x.at, x.wake === undefined ? wakeAt(x.at) : x.wake)
    const ids = [...new Set([...found.keys(), ...await foldersNow()])]
    const info = new Map<string, ProjectInfo>()
    // asked in parts: the helper takes a request of at most 16 KB
    const parts: string[][] = []
    let size = 0
    for (const id of ids) {
      if (!parts.length || size + id.length > 12_000) { parts.push([]); size = 0 }
      parts.at(-1)!.push(id)
      size += id.length + 3
    }
    for (const part of parts) {
      try {
        const r = await o.send({ do: 'home-projects', projects: part })
        if (r.ok && r.projects) for (const x of r.projects) info.set(x.id, x)
      } catch (err) { console.error('web: projects', err) }
    }
    const byId = new Map(wakes.map((w) => [w.id, w]))
    const goals = brain((db) => {
      const all = db.prepare('SELECT id, text, status, COALESCE(updated_at, created_at) AS at FROM goals ORDER BY id DESC LIMIT 200').all() as Omit<StoryGoal, 'steps'>[]
      let steps: { goal: number; text: string }[] = []
      try { steps = db.prepare('SELECT goal_id AS goal, text FROM goal_steps').all() as typeof steps } catch { /* no goal_steps table yet */ }
      return all.map((g): StoryGoal => ({ ...g, steps: steps.filter((s) => s.goal === g.id).map((s) => s.text) }))
    }) ?? []
    return ids.flatMap((id) => {
      const i = info.get(id)
      if (i && !i.exists) return []
      // what its files themselves say: all there is of a folder made with a command, and the newest change where a wake was then
      const to = i?.to != null && i.to <= now() ? Math.floor(i.to) : null
      if (!found.has(id)) {
        if (!i?.files) return []
        const at = to ?? now(), first = Math.min(at, Math.floor(i.from ?? at))
        touch(id, first, wakeAt(first)); touch(id, at, wakeAt(at))
      } else if (to !== null && to > found.get(id)!.lastAt) { const w = wakeAt(to); if (w !== null) touch(id, to, w) }
      const f = found.get(id)!
      const ws = [...f.wakes].sort((a, b) => a - b).map((w) => ({ id: w, title: byId.get(w)?.title ?? null, startedAt: byId.get(w)?.startedAt ?? null }))
      const name = id.split('/').pop()!, title = i?.title ?? name
      return [{ id, name, title, about: i?.about ?? null, ...stateOf({ name, title, lastAt: f.lastAt }, goals, now()), wakes: ws, firstAt: f.firstAt, lastAt: f.lastAt, files: i?.files ?? null }]
    }).sort((a, b) => b.lastAt - a.lastAt)
  }
  async function projectTree(res: ServerResponse, q: URLSearchParams) {
    let project: string
    try { project = checkProject(q.get('project')) } catch { return json(res, 404, { error: 'no such project' }) }
    const r = await o.send({ do: 'home-tree', project })
    if (!r.ok) return json(res, 502, { error: r.error ?? 'the files could not be read' })
    if (r.missing || !r.entries) return json(res, 404, { error: 'no such project' })
    return json(res, 200, { project, entries: r.entries })
  }
  /** What changed in a file: its versions, and what stands between two of them, else the last two. */
  async function fileChanges(res: ServerResponse, q: URLSearchParams) {
    let project: string
    try { project = checkProject(q.get('project')) } catch { return json(res, 404, { error: 'no such project' }) }
    const rel = q.get('path')
    try { checkRel(rel) } catch (err) { return json(res, /no such/.test((err as Error).message) ? 404 : 400, { error: (err as Error).message }) }
    const at = (k: string) => { const v = q.get(k); return v === null ? null : /^(-1|\d{1,6})$/.test(v) ? Number(v) : NaN }
    const [from, to] = [at('from'), at('to')]
    if (Number.isNaN(from) || Number.isNaN(to)) return json(res, 400, { error: 'from and to are numbers of versions' })
    const r = await o.send({ do: 'home-file', project, path: rel! })
    if (!r.ok) return json(res, 502, { error: r.error ?? 'the file could not be read' })
    const data = r.data === undefined ? null : Buffer.from(r.data, 'base64')
    if (r.tooBig || data && (data.length > 1024 * 1024 || !isText(data))) return json(res, 200, { versions: [], from: null, to: null, change: null, why: r.tooBig || isText(data!) ? 'too big' : 'not text' })
    const born = o.keeperData ? readLives(o.keeperData).at(-1)?.bornAt ?? 0 : 0
    const all = withNow(versionsOf(o.log.db, HOME, `${project}/${rel}`, born), data && data.toString('utf8'))
    if (!all.length) return json(res, 404, { error: 'no such file' })
    const b = to ?? all.length - 1, a = from ?? b - 1
    if (b < 0 || b >= all.length || a >= b) return json(res, 400, { error: 'from must be an earlier version than to' })
    return json(res, 200, {
      // the newest ones, with the numbers they have among all
      versions: all.map((v, n) => ({ n, at: v.at, wake: v.wake, how: v.how, whole: v.text !== null })).slice(-MAX_VERSIONS),
      from: a < 0 ? null : a, to: b, change: between(all, a, b), ...(r.missing ? { gone: true } : {}),
    })
  }
  async function homeFile(project: string, rel: string): Promise<Buffer | null> {
    const r = await o.send({ do: 'home-file', project, path: rel })
    return r.ok && r.data !== undefined ? Buffer.from(r.data, 'base64') : null
  }
  async function projectFile(res: ServerResponse, q: URLSearchParams, range?: string) {
    let project: string
    try { project = checkProject(q.get('project')) } catch { return json(res, 404, { error: 'no such project' }) }
    const rel = q.get('path')
    try { checkRel(rel) } catch (err) { return json(res, /no such/.test((err as Error).message) ? 404 : 400, { error: (err as Error).message }) }
    const r = await o.send({ do: 'home-file', project, path: rel! })
    if (!r.ok) return json(res, 502, { error: r.error ?? 'the file could not be read' })
    if (r.tooBig) return json(res, 413, { error: 'the file is over 20 MB', size: r.size })
    if (r.missing || r.data === undefined) return json(res, 404, { error: 'no such file' })
    const data = Buffer.from(r.data, 'base64')
    const name = rel!.split('/').pop()!
    const t = contentType(name)
    // a creature's file never runs here: text is plain text, pictures and sound are shown, the rest is a download
    const type = t.inline ? t.type : isText(data) ? 'text/plain; charset=utf-8' : t.type
    const inline = t.inline || type.startsWith('text/plain')
    return sendPart(res, range, data, {
      'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    })
  }

  // ---- its canvas: the copies the helper keeps. An ended life's went with it into the archive
  function canvasDir(): string | null {
    if (!o.keeperData) return null
    const last = readLives(o.keeperData).at(-1)
    return last?.diedAt ? last.archivePath && join(last.archivePath, CANVAS_COPIES) : join(o.keeperData, CANVAS_DIR)
  }
  function canvasView(left?: string) {
    const dir = left ?? canvasDir()
    const i = dir ? readCanvas(dir) : null
    return { versions: [...(i?.versions ?? [])].reverse(), none: i?.none === true, noBrowser: i?.noBrowser === true, ended: left !== undefined || (o.keeperData ? Boolean(readLives(o.keeperData).at(-1)?.diedAt) : false) }
  }
  /** The newest one with a picture, for Now; none once its page is gone. */
  function canvasNow() {
    const c = canvasView()
    const v = c.none ? undefined : c.versions.find((x) => x.picture)
    return v ? { id: v.id, at: v.at } : null
  }
  async function canvasFile(version: string, rel: string, dir = canvasDir()): Promise<Buffer | null> {
    if (!dir || !/^\d{1,16}$/.test(version)) return null
    try { return await readFile(join(dir, version, rel)) } catch { return null }
  }
  async function canvasPicture(res: ServerResponse, version: string | null, dir = canvasDir()) {
    const of = (from: string | null) => canvasFile(version ?? '', `../${version}.png`, from)
    let data = await of(dir)
    // one that has just come back: the page still shows what the life before left, and asks for its picture
    if (!data && o.keeperData && dir === canvasDir()) { const before = readLives(o.keeperData).findLast((l) => l.diedAt && l.archivePath); if (before) data = await of(join(before.archivePath!, CANVAS_COPIES)) }
    if (!data) return json(res, 404, { error: 'no such picture' })
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': String(data.length), 'cache-control': 'private, max-age=31536000, immutable' })
    return res.end(data)
  }

  /** Talk: messages from it the owner has not read, counted per life so a new life starts fresh. */
  const talkKey = (id: number) => `${id}@${creatureNow()?.lifeId ?? 0}`
  function talkUnread(r: Reads, id: number): number {
    const mark = r.talkMark(talkKey(id))
    return brain((db) => (mark === null
      ? db.prepare("SELECT count(*) AS n FROM messages WHERE direction = 'out' AND at > ?").get(r.floorAt)
      : db.prepare("SELECT count(*) AS n FROM messages WHERE direction = 'out' AND id > ?").get(mark)) as { n: number })?.n ?? 0
  }
  function markTalk(r: Reads, id: number): void {
    const last = brain((db) => (db.prepare('SELECT max(id) AS id FROM messages').get() as { id: number | null }).id ?? 0)
    if (last !== null) r.markTalk(talkKey(id), last)
  }

  /** What it wrote that was neither answered nor put aside, read or not. `said`: when the owner last wrote to it, by the
   *  chat; an older page wrote only into its brain. */
  function unanswered(r: Reads, id: number, said: number): number {
    const aside = r.asideMark(talkKey(id))
    return brain((db) => (db.prepare(`SELECT count(*) AS n FROM messages WHERE direction = 'out'${plainWords(db)} AND ${aside === null ? 'at' : 'id'} > ? AND at > max(?, (SELECT coalesce(max(at), 0) FROM messages WHERE direction = 'in'))`).get(aside ?? r.floorAt, said) as { n: number }).n) ?? 0
  }
  /** Only up to what the page showed: what it wrote since still waits. */
  const putAside = (r: Reads, id: number, message: number): void => r.putAside(talkKey(id), message)

  /** What it holds to be true, likes, can do, and whom and what it knows: the strongest of it. */
  const knows = (): string[] => knowsNow() ?? []
  const knowsNow = (): string[] | null => brain((db) => (db.prepare("SELECT substr(text, 1, 300) AS text FROM nodes WHERE archived = 0 AND kind IN ('belief', 'preference', 'skill', 'person', 'project') ORDER BY strength DESC, id DESC LIMIT 400").all() as { text: string }[]).map((r) => r.text))
  /** What is still on its mind and may have these words, the strongest first; null when it can't be read. */
  const memoriesLike = (l: Looked, most: number): Memory[] | null => brain((db) => {
    // a brain is read by another thread, so what may fit is looked at here; a limit there would count what does not
    const may = l.may('text'), rows = db.prepare(`SELECT id, kind, substr(text, 1, ${TEXT_CAP}) AS text, created_at AS at FROM nodes WHERE archived = 0 AND ${may.sql} ORDER BY strength DESC, id DESC LIMIT 20000`).all(...may.args) as Memory[], out: Memory[] = []
    for (const r of rows) { if (out.length === most) break; if (l.in(r.text)) out.push(r) }
    return out
  })
  /** What it works on now, in its own words. */
  /** Its goals that are not reached, each with what is left to do; null when its brain can't be read. */
  const openGoals = () => brain((db) => goalsWithSteps(db, 200).filter((g) => g.status === 'active').map((g) => ({ text: g.text, steps: g.steps.filter((s) => s.status === 'pending').map((s) => s.text) })))
  const goalsNow = (): string[] => brain((db) => (db.prepare(`SELECT substr(text, 1, ${VOICE_CAP}) AS text FROM goals WHERE status = 'active' ORDER BY COALESCE(updated_at, created_at) DESC LIMIT ?`).all(TODAY_PROJECTS) as { text: string }[]).map((r) => r.text)) ?? []
  /** What changed on its mind in wakes in which it read on the boards; `since`: when this life began. The log is read once. */
  const boardReads = { since: -1, to: 0, at: 0, seq: -1, reads: new Map() as BoardReads, came: [] as Came[] }
  function cameOfBoards(since: number): Came[] {
    const r = boardReads, t = now(), head = maxSeq()
    if (r.since !== since) Object.assign(r, { since, to: 0, at: 0, seq: -1, reads: new Map(), came: [] })
    if (r.seq === head || (t >= r.at && t - r.at < LEAD_CACHE_MS)) return r.came
    addReads(r.reads, slim("type = 'model-tool_call' AND source = 'creature' AND at >= ? AND seq > ? AND seq <= ? AND payload LIKE '%board\\_re%' ESCAPE '\\'", MAX_HABIT_ROWS, Math.max(since, t - HABIT_DAYS * DAY), r.to, head))
    Object.assign(r, { to: head, at: t, seq: head, came: brain((db) => (isV3(db) ? cameIn(db, r.reads) : [])) ?? r.came })
    return r.came
  }
  /** What it did from one moment to another, and in which of its wakes. */
  function didBetween(from: number, to: number): { steps: Step[]; wakes: number[] } | null {
    const t = now(), wakes = brain((db) => db.prepare(`SELECT id, started_at AS startedAt, ended_at AS endedAt FROM wakes WHERE started_at <= ? AND coalesce(ended_at, ?) >= ? ${hasKind(db) ? "AND COALESCE(kind, 'wake') = 'wake'" : ''} ORDER BY id DESC LIMIT 50`).all(to, t, from).reverse() as Span[])
    return wakes && { wakes: wakes.map((w) => w.id), steps: wakes.flatMap((w) => stepsOf(o.log.db, w, o.creatureUid ?? -1, t).steps).filter((s) => s.at >= from && s.at <= to) }
  }

  const hasAsk = (db: BrainDb) => db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'ask'").get() !== undefined
  const hasBrief = (db: BrainDb) => db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'brief'").get() !== undefined
  /** Neither a question, which has a place of its own, nor the words that take one back. */
  const plainWords = (db: BrainDb) => `${hasAsk(db) ? ' AND ask IS NULL' : ''}${hasBrief(db) ? " AND json_extract(brief, '$.settles') IS NULL" : ''}`
  /** Which is the newest question it asked its person or took back, to know a new one by; null for none. */
  const lastQuestion = (): string | null => brain((db) => { const r = hasAsk(db) ? db.prepare(`SELECT id, at FROM messages WHERE ask IS NOT NULL${hasBrief(db) ? ' OR brief IS NOT NULL' : ''} ORDER BY id DESC LIMIT 1`).get() : undefined; return r ? `${r.id}@${r.at}` : null }) ?? null
  function talkRows(count: number, before: number): BrainWord[] | null {
    return brain((db) => talkIn(db, count, before))
  }

  /** Reads the log once, so the first page asked for does not wait for that. */
  const warm = () => { nowView(); readTouches(); afterwards(leadCache, () => { hotLeads() }) }

  const note = (payload: Record<string, unknown>) => { o.log.append({ at: now(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) }

  /** What its body grew into; null before its first night, or when nobody lives here. */
  function body(whole = false) {
    const life = o.keeperData ? readLives(o.keeperData).find((l) => l.diedAt === null) : undefined
    if (!o.backupDir || !life) return null
    return (whole ? bodyHistory : bodyView)(o.backupDir, now(), life.bornAt + (lifeAt(life, readPause(o.keeperData!), now()).pausedMs ?? 0), readRules(o.globalData ?? o.keeperData!).who)
  }
  return { route, warm, resume: () => roleRoutes?.resume(), canvasNow, note, needs, answerBody, doer, listing, short, works, wildness, feelings, body, streams, authed, talkUnread, markTalk, unanswered, putAside, lastQuestion, talkRows, knows, memoriesLike, goalsNow, openGoals, cameOfBoards, day, didBetween, send: o.send, canvasFile, homeFile }
}
type Site = ReturnType<typeof makeSite>

const SCOPED = /^\/api\/c\/(\d{1,4})(\/[^?]*)?(\?.*)?$/
const REMOTE = /^\/api\/c\/(h\d{1,6})(?::|%3[aA])(\d{1,4})(\/[^?]*)?(\?.*)?$/
const LIVE = /^\/api\/(?:c\/(?:(h\d{1,6})(?::|%3[aA]))?(\d{1,4})\/)?(canvas|projects)\/live$/
const PROXY_MAX = 1_000_000
const ELSEWHERE = 'that is not possible yet for a creature on another machine'

/** The observatory: creature 1 at /api/..., every creature also at /api/c/:id/..., one login for all. */
export function startWeb(o: WebOptions): Promise<Web> {
  // a host agent has no sign-in of its own
  const signedFrom = o.mtls ? null : o.globalData ?? o.keeperData ?? null
  const sessions = new SignIns(signedFrom, (o.clock ?? systemNow)(), [(signedFrom && readPasswordHash(signedFrom)) || o.passwordHash, ...(o.appKeyHash ? [o.appKeyHash] : [])])
  const sites = new Map<number, Site>()
  const list = () => o.creatures?.list() ?? [{ id: 1, runtime: 'bare' as const }]
  const purposes = o.keeperData ? new Purposes(o.keeperData) : undefined
  const siteOf = (id: number): Site | null => {
    if (id === 1) return root
    if (!list().some((c) => c.id === id)) return null
    const cached = sites.get(id)
    if (cached) return cached
    const so = o.creatures?.options(id)
    if (!so) return null
    const s = makeSite({ ...so, passwordHash: o.passwordHash, sessions, scoped: true, trusted: !!o.mtls, globalData: o.globalData ?? o.keeperData, society: o.creatures ? society : undefined, boards, nameOf: (n) => nameOf(n), siteId: id, ...(purposes ? { purposes } : {}) })
    sites.set(id, s)
    return s
  }
  const fed = o.federation
  /** Who took over from whom, by the number of each: only those who live now. */
  const handed = (): Map<number, { from?: number; to?: number; trouble?: string }> => {
    const by = new Map<number, { from?: number; to?: number; trouble?: string }>(), lives = (l: { creature: number; life: number }) => people.life(l.creature)?.id === l.life
    // nobody has a project or a handover before the file is there
    if (!work || !existsSync(join(dirname(o.boardDb!), 'projects.db'))) return by
    for (const h of work.all().handOvers()) if (h.doneAt !== null) {
      if (lives(h.heir)) by.set(h.heir.creature, { ...by.get(h.heir.creature), from: h.of.creature, ...(h.trouble ? { trouble: h.trouble } : {}) })
      if (lives(h.of)) by.set(h.of.creature, { ...by.get(h.of.creature), to: h.heir.creature })
    }
    return by
  }
  const all = () => { const by = handed(); return [...list().flatMap((c) => {
    const s = siteOf(c.id)
    if (!s) return []
    try { return [{ id: c.id, runtime: c.runtime, ...s.listing(), ...(c.runtime === 'container' ? {} : { room: undefined }), ...(by.has(c.id) ? { handed: by.get(c.id) } : {}), ...(fed ? { host: null } : {}) }] } catch (err) { console.error('web: creature', c.id, err); return [] }
  }), ...(fed?.fed.creatures() ?? [])] }
  const society = () => {
    const creatures = list().flatMap((c) => {
      const s = siteOf(c.id)
      if (!s) return []
      try { const { preparing, ...v } = s.short(); return [{ id: c.id, runtime: c.runtime, ...v, preparing }] } catch (err) { console.error('web: creature', c.id, err); return [] }
    })
    const one = creatures.find((c) => c.id === 1)
    // creature 1's place is free when nobody lives there and nobody is being born there
    const remote = (fed?.fed.creatures() ?? []).map((c) => ({ id: c.id, name: c.name ?? null, state: c.state ?? null, runtime: c.runtime ?? null, lifeId: c.lifeId ?? null, day: c.day ?? null, host: c.host }))
    return {
      creatures: [...creatures.map(({ preparing: _, ...c }) => c), ...remote],
      bare: { free: o.bareHost !== false && (!one || ((one.state === 'empty' || one.state === 'dead') && !one.preparing)) },
    }
  }
  const wildAll = () => {
    const posts = new Map<number, number>()
    if (o.boardDb && existsSync(o.boardDb)) {
      const b = new Board(o.boardDb, Date.now, { readOnly: true })
      try { for (const p of b.posts()) posts.set(p.creatureId, (posts.get(p.creatureId) ?? 0) + 1) } finally { b.close() }
    }
    return list().flatMap((c) => {
      const s = siteOf(c.id)
      if (!s) return []
      try { return [{ creatureId: c.id, ...s.wildness(), posts: posts.get(c.id) ?? 0 }] } catch (err) { console.error('web: wildness', c.id, err); return [] }
    })
  }
  /** What each creature with a limit in money spent today, and that limit: by the relay's count, which is what holds it to it. */
  async function moneyToday(): Promise<Map<number, { spent: number; of: number }>> {
    const out = new Map<number, { spent: number; of: number }>()
    // a host agent has no models of its own
    if (o.mtls) return out
    const models = (await o.send({ do: 'model-list' }).catch(() => null))?.models?.filter((m) => m.money && !m.broken && m.given?.length)
    const spend = models?.length ? (await o.send({ do: 'model-spend' }).catch(() => null))?.spend : undefined
    for (const m of spend ? models! : []) for (const g of m.given!) {
      const share = (limitOf(m, g) as { day: number | null }).day
      // without a share of its own it stops when all of them together have used what the model may cost
      out.set(g.creature, share === null ? { spent: spend![m.id]?.day ?? 0, of: m.money!.day } : { spent: spend![m.id]?.creatures[g.creature]?.day ?? 0, of: share })
    }
    return out
  }
  async function needsNow(q?: URLSearchParams) {
    const g = new Gathering((o.clock ?? systemNow)())
    // a host agent has no connections, roles or lab
    const has = async (c: AnyCommand) => (o.mtls ? undefined : o.send(c).catch(() => null))
    const [money, asked, trials, temp] = await Promise.all([moneyToday(), has({ do: 'ask-list' }), has({ do: 'trial-list' }), has({ do: 'temp-get' })])
    const home = o.mtls || !o.keeperData ? undefined : readHome(o.keeperData).creature
    const waits: Wait[] = []
    const from = (what: Parameters<Gathering['missing']>[0], ok: boolean, list: () => Wait[]) => { try { if (!ok) throw new Error('the helper did not say'); waits.push(...list()) } catch (err) { console.error('web: needs', what, (err as Error).message); g.missing(what) } }
    from('asks', asked === undefined || asked?.ok === true, () => asked?.ask?.asks?.filter((a) => a.state === 'waiting').map((a) => ofAsk(a, nameOf)) ?? [])
    if (asked?.ask?.away) g.missing('calls')
    from('training', trials === undefined || trials?.ok === true, () => trials?.trial?.runs?.filter((r) => r.waits && r.creature !== undefined).map(ofTrial) ?? [])
    from('temporary', temp === undefined || temp?.ok === true, () => temp?.temporary?.waits.map((w) => ofTemp(w, home ?? 0)) ?? [])
    from('projects', true, () => work?.waiting().map(ofWork) ?? [])
    from('jobs', true, () => jobs?.waiting().map(ofJob) ?? [])
    from('whiteboards', true, () => whiteboards?.waits().map(ofWhiteboard) ?? [])
    from('talk', true, () => (o.mtls ? [] : chat?.questions(list().map((c) => c.id), (id) => siteOf(id)?.lastQuestion() ?? null).map(ofQuestion) ?? []))
    from('files', true, () => { const here = new Set(list().map((c) => c.id)); return o.mtls || !chat ? [] : ofRoom(chat.chat().filesRoom().of.filter((x) => here.has(x.creature!))) })
    from('starts', true, () => ofStarts(starts?.list() ?? []))
    // what they wrote that still waits for an answer
    let open: Record<string, number> = {}
    // a host agent does not know: the observatory says with its question how many of whom
    if (o.mtls) open = Object.fromEntries((q?.get('wrote') ?? '').split(',').flatMap((x) => { const m = /^(\d{1,4}):(\d{1,9})$/.exec(x); return m ? [[m[1]!, Number(m[2])]] : [] }))
    else if (boards) try {
      withReads((r) => { for (const { id } of list()) { const s = siteOf(id); if (s) open[String(id)] = s.unanswered(r, id, chat?.lastSaidTo(id) ?? 0) } })
      if (afar) Object.assign(open, chat!.unansweredAfar())
    } catch (err) { console.error('web: what they wrote', err) }
    // who did that job is dead, and somebody else may live in its place
    const isGone = (w: Wait) => w.from === 'job' && w.what === 'gone', shown = new Set<number>()
    for (const { id } of list()) {
      // the first look at a long log takes seconds: others are answered in between
      await new Promise((r) => setImmediate(r))
      const s = siteOf(id)
      if (!s) continue
      // a copy in an experiment lives only when it is its turn, and stops at the end: the experiment says how it goes
      try { if (s.short().experiment) { shown.add(id); continue } } catch { /* it is asked below, and what is wrong is said there */ }
      const mine = waits.filter((w) => w.creature === id && !isGone(w))
      try { const n = s.needs(open[String(id)] ?? 0, money.get(id) ?? null, mine); if (n) g.add(id, n, n === 'unreadable' ? nameOf(id) : null); if (n && n !== 'unreadable') shown.add(id) } catch (err) { console.error('web: needs', id, err); g.add(id, 'unreadable') }
    }
    for (const w of waits) if (isGone(w) || !shown.has(w.creature)) g.loose(isGone(w) ? { ...w, creature: 0 } : w, w.creature ? nameOf(w.creature) : null)
    if (fed) addHosts(g, fed.fed, afar && ((id) => open[id] ?? 0))
    let later: Needs['later'] = []
    // a host agent has no page of its own on which anything was put off
    if (o.keeperData && !o.mtls) try { withReads((r) => { later = r.later((o.clock ?? systemNow)()) }) } catch (err) { console.error('web: what was put off', err) }
    const all = g.done(later)
    // so that an answer can stand in the conversation with the words it was asked in
    asking.clear()
    for (const r of all.creatures) for (const x of r.reasons) for (const w of x.waits ?? []) asking.set(w.id, { who: String(r.id), name: r.name, wait: w })
    return all
  }
  const asking = new Map<string, { who: string; name: string | null; wait: Omit<Wait, 'creature'> }>()
  const answers: Pick<Answering, 'body' | 'host' | 'aside' | 'later' | 'keeps' | 'talk' | 'now' | 'temp'> = {
    ...(o.mtls ? {} : { temp: { list: async () => { const r = await o.send({ do: 'temp-get' }); if (!r.ok || !r.temporary) throw new Error(r.error ?? 'the helper did not say'); return r.temporary.waits }, send: (c, creature) => o.send(Object.assign({ creature }, c)),
      // it stays whatever comes of this: without a draft it can still be trained by hand
      draft: async (creature, life) => {
        const genes = (c: AnyCommand) => o.send(Object.assign({ creature }, c)), now = await genes({ do: 'genes-give' }), g = now.ok ? now : await genes({ do: 'genes-give', life })
        if (!g.ok || !g.genome) return null
        const by = o.keeperData ? readHome(o.keeperData).creature : undefined, r = await o.send({ do: 'genome-add', genome: g.genome, ...(by ? { wrote: by } : {}) })
        return r.card?.mark ?? null
      } } }),
    now: () => (o.clock ?? systemNow)(),
    talk: async (word, text) => (o.mtls ? false : await chat?.answerQuestion(word, text) ?? false),
    keeps: (need) => {
      const q = o.mtls ? undefined : asking.get(need)
      return (b) => {
        const said = q && saidTo(q.wait, b, q.name ?? undefined)
        if (said) chat?.keepAnswer(q.who, q.wait.text, { ok: true, say: said, answered: true, ...(q.wait.permit || (q.wait.always && b.yes === true && b.for === 'always') ? { whole: true, ...gaveBy(q.wait, b, (o.clock ?? systemNow)()) } : {}) })
      }
    },
    later: (need, until) => {
      if (!o.keeperData || o.mtls) throw new Error('nothing can be put off here')
      withReads((r) => r.putOff(need, until, (o.clock ?? systemNow)()))
    },
    aside: (creature, message) => {
      if (creature.includes(':')) return chat?.putAsideAfar(creature, message) ?? false
      const id = Number(creature), s = o.mtls ? null : siteOf(id)
      if (s) withReads((r) => s.putAside(r, id, message))
      return !!s
    },
    body: (creature, at, yes) => siteOf(creature)?.answerBody(at, yes) ?? null,
    host: (host, need, b) => !fed?.hosts.byId(host) ? null : (async () => {
      const r = await fed.fed.request(host, 'POST', `/api/needs/${need}`, { 'content-type': 'application/json' }, Buffer.from(JSON.stringify(b))).catch(() => null)
      if (!r) return { status: 502, body: { ok: false, error: 'that host cannot be reached' } }
      let v: Record<string, unknown> = {}
      try { v = obj(JSON.parse((await r.body()).toString('utf8'))) } catch { /* said below */ }
      if (r.status !== 200 && typeof v.error !== 'string') return { status: 502, body: { ok: false, error: 'that host did not answer properly' } }
      // the list knows of it at once; what else changed there is asked afterwards
      if (r.status === 200) fed.fed.settled(host, need)
      void fed.fed.look(host)
      const { needs: _, ...body } = v
      return { status: r.status, body }
    })(),
  }
  async function many(req: IncomingMessage, res: ServerResponse) {
    const say = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    let steps
    try { steps = readSteps(await readBody(req)) } catch (err) { return say(400, { ok: false, error: (err as Error).message }) }
    let elsewhere = false
    const out = await doMany(steps, (id) => siteOf(id)?.doer ?? null, async (host, list) => {
      if (!fed?.hosts.byId(host)) throw new Error('no such host')
      elsewhere = true
      const r = await fed.fed.request(host, 'POST', '/api/many', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ steps: list }))).catch(() => { throw new Error('that host cannot be reached') })
      const body = await r.body()
      if (r.status === 404) throw new Error('that host has to be updated first')
      if (r.status !== 200) throw new Error('that host refused')
      return JSON.parse(body.toString('utf8')) as Outcome
    })
    // so that the list of what needs you knows of it at once
    if (elsewhere) await Promise.race([fed!.fed.poll().catch(() => {}), new Promise((r) => setTimeout(r, 3000).unref())])
    return say(200, out)
  }
  const worksAll = () => list().flatMap((c) => {
    const s = siteOf(c.id)
    if (!s) return []
    try { return [{ creatureId: c.id, ...s.works() }] } catch (err) { console.error('web: works', c.id, err); return [] }
  })
  const bodyAll = () => list().flatMap((c) => {
    const s = siteOf(c.id)
    if (!s) return []
    try { return [{ creatureId: c.id, evolution: s.body() }] } catch { return [{ creatureId: c.id, evolution: null, broken: true }] } // evolution.ts said why
  })
  const { mtls, ...rest } = o
  const say = jsonAnswer
  const withReads = <T>(fn: (r: Reads) => T): T => { const r = new Reads(join(o.keeperData!, 'reads.db'), o.clock ?? systemNow); try { return fn(r) } finally { r.close() } }
  const places = new Map<number, { keeperData?: string; brainPath: string }>()
  const place = (id: number) => {
    // kept: to ask for the options opens its log
    const p = places.get(id) ?? (id === 1 ? o : o.creatures?.options(id))
    if (!p?.keeperData) return null
    places.set(id, p)
    return { keeper: p.keeperData, brain: p.brainPath }
  }
  const people = peopleOf({ ids: () => list().map((c) => c.id), clock: o.clock ?? systemNow, place, ...((o.globalData ?? o.keeperData) ? { house: (o.globalData ?? o.keeperData)! } : {}) })
  const afar = fed && o.boardDb && o.keeperData && !o.mtls ? new Afar(dirname(dirname(o.boardDb)), o.clock ?? systemNow, fed.hosts) : undefined
  /** A question to the host of a creature that lives there, answered with JSON. */
  const toHost = async (id: number, method: string, path: string, body?: unknown, ms?: number): Promise<Record<string, unknown>> => {
    const at = afar!.at(id)
    if (!at || !fed!.hosts.byId(at.host)) throw new Error('no such creature')
    const r = await fed!.fed.request(at.host, method, `/api/c/${at.n}${path}`, { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body === undefined ? undefined : Buffer.from(JSON.stringify(body)), ms).catch(() => { throw new Error('that host cannot be reached') })
    let v: Record<string, unknown> = {}
    try { v = obj(JSON.parse((await r.body()).toString('utf8'))) } catch { /* said below */ }
    if (r.status !== 200 && v.ok !== false) throw new Error('that host did not answer properly')
    return v
  }
  const chat = o.boardDb && o.keeperData && !o.mtls ? chatRoutes({
    live: (req, read, page) => { const origin = fromHere(req); return origin === null ? null : live.give(origin, '1', read, page) },
    ...((o.globalData ?? o.keeperData) ? { look: (raw: Buffer, x: { file: string; from: string | null; keep: boolean }) => proposed((o.globalData ?? o.keeperData)!, readFileSync(join(o.publicDir ?? fileURLToPath(new URL('../public/', import.meta.url)), 'tokens.css'), 'utf8'), raw, { ...x, now: (o.clock ?? systemNow)() }) } : {}),
    chatDb: join(dirname(o.boardDb), 'chat.db'), boardDb: o.boardDb, now: o.clock ?? systemNow, json: say, readBody, people: afar ? withAfar(people, afar.people) : people, uses: (room): string | null => work?.uses(room) ?? null, leads: (room): number | null => work?.leads(room) ?? null,
    ...(afar ? { afar: { of: afar, here: (host) => fed!.fed.hosts().some((h) => h.id === host && h.status === 'online'), pairedAt: (host) => fed!.hosts.byId(host)?.pairedAt ?? 0,
      talk: async (id, count, before) => { const v = await toHost(id, 'GET', `/messages?count=${count}&before=${before}`, undefined, 10_000); if (v.brain !== 'ok') throw new Error('its brain cannot be read'); return { life: typeof v.life === 'number' ? v.life : null, rows: readTalk(v.messages) } } } } : {}),
    ask: async (c, about) => {
      let r: Result
      try { r = await o.send(c) } catch (err) { r = { ok: false, error: (err as Error).message } }
      if (about) try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: c.do, ok: r.ok, ...about, ...(r.error ? { error: r.error } : {}) } }) } catch { /* it ran */ }
      return r
    },
    talk: (id, count, before) => siteOf(id)?.talkRows(count, before) ?? null,
    feelings: (id) => siteOf(id)?.feelings() ?? null,
    // on a full disk its marks cannot even be opened: the chat is shown without the numbers then
    talkUnread: (id) => { try { return withReads((r) => siteOf(id)?.talkUnread(r, id) ?? 0) } catch (err) { if (isFull(err)) return 0; throw err } },
    markTalk: (id) => withReads((r) => siteOf(id)?.markTalk(r, id)),
    tell: async (id, c, about) => {
      // its own host keeps it in the log there
      if (id >= REMOTE_BASE) try { return await toHost(id, 'POST', '/command', c) as Result } catch (err) { return { ok: false, error: (err as Error).message } }
      const s = siteOf(id)
      if (!s) return { ok: false, error: 'no such creature' }
      let r: Result
      try { r = await s.send(c) } catch (err) { r = { ok: false, error: (err as Error).message } }
      try { s.note({ do: c.do, ok: r.ok, ...about, ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
      return r
    },
  }) : undefined
  if (fed && chat && afar) fed.fed.told = chat.fromHost
  const work: TeamProjects | undefined = chat ? projectRoutes({
    day: (id) => siteOf(id)?.day() ?? null, paces: () => jobs?.paces() ?? [], fits: async (text, many) => await jobs?.fits(text, many) ?? [],
    projectsDb: join(dirname(o.boardDb!), 'projects.db'), now: o.clock ?? systemNow, people, chat: chat.chat, json: say, readBody,
    log: (payload) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } },
    kinds: async () => { const r = await o.send({ do: 'connection-list' }).catch(() => null); return r?.ok && r.connect?.connections ? kindsBy(r.connect.connections) : null },
  }) : undefined
  const whiteboards: WhiteboardRoutes | undefined = chat ? whiteboardRoutes({
    whiteboardsDb: join(dirname(o.boardDb!), 'whiteboards.db'), now: o.clock ?? systemNow, people, chat: chat.chat, json: say, readBody, page: (id) => siteOf(id)?.canvasNow() ?? null,
    live: (req, version, read) => { const origin = fromHere(req); return origin === null ? null : live.give(origin, version, read) },
    log: (payload) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } },
    ask: (c) => o.send(c).catch((err): Result => ({ ok: false, error: (err as Error).message })),
  }) : undefined
  const howOf = (id: number) => {
    const p = place(id), t = p ? readOnTask(p.keeper, people.life(id)?.id) : null
    // one that comes for tasks is stopped between them, and takes jobs all the same
    return howIs(p?.brain ?? '', p !== null && (t ? t.held === true : existsSync(join(dirname(p.brain), 'control', 'pause'))), (o.clock ?? systemNow)(), t?.ready)
  }
  /** How each did in its tests, last. The helper keeps them; without its answer nobody was tested. */
  const testMarks = async (): Promise<Map<number, Tested[]>> => {
    const r = await o.send({ do: 'trial-progress' }).catch(() => null)
    return new Map((r?.ok ? r.trial?.progress ?? [] : []).map((p) => [p.creature, p.tests.map((t) => ({ name: t.name, about: t.about, right: t.now.right, of: t.now.of }))]))
  }
  /** What those on paired hosts know, as their hosts say it. One that is away, or from before this, says nothing. */
  const farMinds = () => Promise.all((fed?.fed.creatures() ?? []).filter((c) => c.alive === true && !c.copy).map(async (c) => {
    let knows: string[] | null = null
    try {
      const r = await fed!.fed.request(c.host, 'GET', `/api/c/${c.id.split(':')[1]}/knows`, { accept: 'application/json' }, undefined, 5000), v = obj(JSON.parse((await r.body()).toString('utf8'))).knows
      if (r.status === 200 && Array.isArray(v)) knows = v.filter((x): x is string => typeof x === 'string').slice(0, 400).map((x) => x.slice(0, 300))
    } catch { /* it can't be reached */ }
    return { id: c.id, name: typeof c.name === 'string' ? c.name : null, paused: c.paused === true, knows }
  }))
  const jobs: JobRoutes | undefined = chat ? jobRoutes({
    jobsDb: join(dirname(o.boardDb!), 'jobs.db'), now: o.clock ?? systemNow, people, chat: chat.chat, json: say, readBody, zone: () => savedZone(o.keeperData) ?? o.timeZone ?? ownZone(),
    how: howOf, knows: (id) => siteOf(id)?.knows() ?? [], tests: testMarks, afar: farMinds, did: (id, from, to) => siteOf(id)?.didBetween(from, to) ?? null,
    log: (payload) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } },
  }) : undefined
  const boards = o.boardDb && o.keeperData ? societyRoutes({
    boardDb: o.boardDb, readsDb: join(o.keeperData, 'reads.db'), now: o.clock ?? systemNow,
    // a copy made for a test or an experiment is on no board
    known: () => [
      ...list().flatMap((c) => { const s = siteOf(c.id); if (!s) return []; try { const v = s.short(); return v.copy ? [] : [{ creatureId: c.id as CreatureKey, name: v.name }] } catch { return [] } }),
      ...(fed?.fed.creatures() ?? []).map((c) => ({ creatureId: c.id as CreatureKey, name: (c.name as string | null | undefined) ?? null })),
    ],
    came: () => list().flatMap((c) => {
      const s = siteOf(c.id), l = people.life(c.id)
      if (!s || !l || l.bornAt === null || s.short().experiment) return []
      const came = s.cameOfBoards(l.bornAt)
      return came.length ? [{ creatureId: c.id, name: s.short().name, came }] : []
    }),
    talkUnread: (r) => ({ ...Object.fromEntries(list().flatMap((c) => { const s = siteOf(c.id); if (!s) return []; try { return [[String(c.id), s.talkUnread(r, c.id)]] } catch { return [] } })), ...(afar ? chat!.unreadAfar() : {}) }),
    ...(afar ? { readAfar: chat!.readAfar } : {}),
    ...(chat ? { quiet: chat.quiet } : {}),
    markTalk: (r, id) => {
      if (typeof id === 'string' && /^h\d{1,6}:\d{1,4}$/.test(id)) return true // on its own host: nothing kept here
      const n = Number(id)
      const s = Number.isInteger(n) ? siteOf(n) : null
      if (!s) return false
      s.markTalk(r, n)
      return true
    },
    json: say,
    readBody,
  }) : undefined
  const nameOf = (id: number) => { try { return siteOf(id)?.short().name ?? null } catch { return null } }
  /** The house for the owner's Telegram: by the same addresses as the pages, signed in for as long as this runs. */
  const inside = randomBytes(32).toString('hex')
  const house: HouseCall = async (method, path, body) => {
    const at = server.address()
    if (typeof at !== 'object' || !at) throw new Error('the pages are not there yet')
    // wherever it listens; on every address also means on this one
    const host = at.address === '0.0.0.0' || at.address === '::' ? '127.0.0.1' : at.address, base = `http://${host.includes(':') ? `[${host}]` : host}:${at.port}`
    const r = await fetch(`${base}/api${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(120_000), headers: { cookie: `session=${inside}`, origin: base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, body: await r.json() }
  }
  const telegram = chat && jobs ? new Telegram({ dir: o.keeperData!, call: house, ...o.telegram, log: (payload) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } } }) : undefined
  if (telegram) sessions.add(inside, Infinity, (o.clock ?? systemNow)())
  const starts = chat && jobs ? new Starts({ db: join(o.keeperData!, 'starts.db'), now: o.clock ?? systemNow, chat: chat.chat, people, jobs, send: (c) => o.send(c), ...(work ? { tickets: { handed: () => work.all().deaf(), hears: (id: number) => work.all().hears(id), again: (id: number, v: { title: string; from: string }) => work.all().ticketAgain(id, v), add: (id: number, v: { title: string; text: string; link: string | null; from: string }) => work.all().ticket(id, v), has: (id: number) => work.all().list().some((p) => p.id === id && !['done', 'ended'].includes(p.state)) } } : {}), ...o.outside, log: (payload) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } } }) : undefined
  const ownerLog = (payload: Record<string, unknown>) => { try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload }) } catch { /* it ran */ } }
  const evoflock = o.keeperData && !mtls ? new Evoflock({ dir: o.keeperData, clock: o.clock ?? systemNow, log: ownerLog, ...o.evoflock }) : undefined
  const drafts = o.keeperData && !mtls ? draftRoutes({
    writers: () => list().flatMap((c) => { const v = siteOf(c.id)?.short(); return v && !v.copy && v.state !== 'empty' && v.state !== 'dead' ? [{ id: c.id, name: v.name, life: v.lifeId }] : [] }),
    ask: (c, creature) => o.send(creature === undefined ? c : { ...c, creature } as AnyCommand).catch((err): Result => ({ ok: false, status: 502, error: err instanceof Error ? err.message : String(err) })),
    chat: () => chat?.chat() ?? null, now: o.clock ?? systemNow, purposes: purposes!, readBody, json: say, log: ownerLog,
    publications: makePublications(join(o.keeperData, 'board', 'publications.json'), o.clock ?? systemNow),
  }) : undefined
  const training = o.keeperData && !mtls ? trainingRoutes({
    ask: (c) => o.send(c).catch((err): Result => ({ ok: false, status: 502, error: err instanceof Error ? err.message : String(err) })),
    chat: () => { if (!chat) return null; chat.fresh(); return chat.chat() }, name: (id) => nameOf(id), purposes: purposes!, readBody, json: say, log: ownerLog,
  }) : undefined
  const search = chat && boards && work && jobs && whiteboards ? searchRoutes({
    here: () => list().map((c) => ({ id: c.id, read: () => {
      const s = siteOf(c.id)
      try { const v = s?.short(); return !s || !v || v.copy || v.state === 'empty' ? null : { id: c.id, name: v.name, alive: v.state !== 'dead', goals: v.state === 'dead' ? [] : s.goalsNow() } } catch (err) { console.error('web: creature', c.id, err); return null }
    } })),
    afar: () => (fed?.fed.creatures() ?? []).filter((c) => !c.copy).map((c) => ({ id: c.id, name: typeof c.name === 'string' ? c.name : null, alive: c.alive === true })),
    memories: (id, l, most) => siteOf(id)?.memoriesLike(l, most) ?? null,
    jobs: jobs.list, olderJobs: jobs.olderLike, projects: work.list, starts: () => starts?.list() ?? [], candidates: jobs.everyone, tests: testMarks,
    freshTalk: chat.fresh, rooms: () => chat.chat().rooms().map((r) => ({ id: r.id, kind: r.kind, name: r.name, closed: r.closed, members: r.members.map((m) => ({ id: chat.key(m.creature), name: m.name })) })),
    said: (l, most) => chat.chat().find(l, { limit: most }), files: (l, most) => chat.chat().findFiles(l, most).map((x) => ({ ...x, creature: x.creature === null ? null : chat.key(x.creature) })), key: chat.key,
    posts: boards.find, whiteboards: whiteboards.find, now: o.clock ?? systemNow, json: say,
  }) : undefined
  const handOver = chat && work && whiteboards ? handOverRoute({
    send: (c, creature) => o.send(creature === undefined ? c : { ...c, creature } as AnyCommand).catch((err): Result => ({ ok: false, error: (err as Error).message })),
    people, chat: () => { chat.fresh(); return chat.chat() }, projects: work.all, whiteboards: whiteboards.all, json: say, readBody, log: ownerLog,
    goals: (id) => siteOf(id)?.openGoals() ?? null,
  }) : undefined
  const root = makeSite({ ...rest, moved: (from, to) => { jobs?.moved(from, to); work?.moved(from, to) }, ...(purposes ? { purposes } : {}), ...(drafts ? { drafts } : {}), ...(training ? { training } : {}), ...(handOver ? { handOver } : {}), ...(evoflock ? { ticket: (bench: string) => evoflock.ticket(bench), official: { list: () => evoflock.benchmarks(), text: (id: string) => evoflock.benchmark(id) }, hub: evoflockRoutes({ site: evoflock, ask: async (c) => { try { return await o.send(c) } catch (err) { return { ok: false, status: 502, error: err instanceof Error ? err.message : String(err) } } }, json: say, readBody, log: ownerLog }) } : {}), nameOf, noteTo: (id, payload) => siteOf(id)?.note(payload), trusted: !!mtls, sessions, all, society: o.creatures || fed ? society : undefined, wildAll, worksAll, bodyAll, boards, house: { needs: needsNow, answers, many, roles: { people, chat: () => chat?.chat() ?? null, boards: (fn) => { if (!o.boardDb) return null; const b = new Board(o.boardDb, o.clock ?? systemNow); try { return fn(b) } finally { b.close() } }, work, how: howOf, whiteboards: () => whiteboards?.open() ?? [] } }, chat, work, jobs, whiteboards, ...(search ? { search } : {}), ...(starts ? { starts: startRoutes({ starts, json: say, readBody }) } : {}), ...(telegram ? { phone: telegramRoutes({ telegram, json: say, readBody }) } : {}) })

  /** A creature of another host: the request goes on to that host as the observatory's own, with no cookie or address. */
  async function proxy(req: IncomingMessage, res: ServerResponse, r: RegExpExecArray) {
    const fail = (status: number, error: string) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify({ error })) }
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      let same = false
      try { same = req.headers.origin === undefined || new URL(req.headers.origin).host === req.headers.host } catch { /* malformed */ }
      if (!same) return fail(403, 'cross-origin request refused')
    }
    if (!root.authed(req)) return fail(401, 'login required')
    if (!fed!.hosts.byId(r[1]!)) return fail(404, 'no such creature')
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) { size += (c as Buffer).length; if (size > PROXY_MAX) return fail(413, 'too large'); chunks.push(c as Buffer) }
    const home = o.boardDb ? dirname(dirname(o.boardDb)) : o.keeperData
    if (r[3] === '/creature/model' && (method === 'PUT' || method === 'GET') && home) return farMind(res, r[1]!, Number(r[2]), home, method === 'PUT' ? Buffer.concat(chunks) : null)
    // its life there is over: so is what it had here
    if (method === 'POST' && r[3] === '/creature/end' && home) res.on('finish', () => { if (res.statusCode === 200) void o.send({ do: 'far-gone', far: remoteId(home, r[1]!, Number(r[2])) }).catch(() => {}) })
    const headers: Record<string, string> = {}
    for (const h of ['content-type', 'accept', 'last-event-id', 'range']) if (typeof req.headers[h] === 'string') headers[h] = req.headers[h] as string
    let up
    try { up = await fed!.fed.request(r[1]!, method, `/api/c/${r[2]}${r[3] ?? ''}${r[4] ?? ''}`, headers, chunks.length ? Buffer.concat(chunks) : undefined) } catch { return fail(502, 'that host cannot be reached') }
    // what was done there may be what needed the person: the list is not to show it until the next round of questions
    if (method !== 'GET' && method !== 'HEAD' && up.status === 200) {
      const look = fed!.fed.look(r[1]!)
      if (r[3]?.startsWith('/saidvsdid/fine')) await Promise.race([look, new Promise((x) => setTimeout(x, 3000).unref())])
    }
    const out: Record<string, string> = {}
    for (const h of ['content-type', 'cache-control', 'content-disposition', 'content-length', 'content-range', 'accept-ranges']) if (typeof up.headers[h] === 'string') out[h] = up.headers[h] as string
    out['x-content-type-options'] = 'nosniff'
    // a creature's file from there is held to the same rules as one from here: it never runs on this page
    if (r[3] === '/projects/file') out['content-security-policy'] = "default-src 'none'; sandbox"
    res.writeHead(up.status, out)
    // a host that drops the stream ends it here too
    up.stream.on('error', () => res.end())
    up.stream.on('close', () => res.end())
    up.stream.pipe(res)
    req.on('close', () => up.stream.destroy())
  }

  /** What a creature on a paired computer thinks with. A model of this house stays here with its key and its money: the
   *  house gives the creature a token, tells its computer the token and what there is to know of the model, and has it
   *  give the creature that model. `sent`: the change that was asked for; null to read. */
  async function farMind(res: ServerResponse, host: string, n: number, home: string, sent: Buffer | null) {
    const say = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    const ask = (c: AnyCommand): Promise<Result> => o.send(c).catch((err): Result => ({ ok: false, error: (err as Error).message }))
    const there = async (method: string, path: string, body?: unknown) => {
      const up = await fed!.fed.request(host, method, path, body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json' }, body === undefined ? undefined : Buffer.from(JSON.stringify(body)))
      let said: Record<string, unknown> = {}
      try { said = obj(JSON.parse((await up.body()).toString('utf8'))) } catch { /* said nothing */ }
      return { status: up.status, said }
    }
    const rid = remoteId(home, host, n), at = `/api/c/${n}/creature/model`
    try {
      if (!sent) {
        const up = await there('GET', at), m = obj(up.said.model), g = isFarModel(m.id) ? await ask({ do: 'far-get', far: rid }) : null, own = g?.far?.mind
        // its computer was out of the house and came back: what the creature had here was taken from it, and that computer doesn't know
        const lost = g?.ok === true && !own ? { model: { ...m, id: String(m.id).slice(farModel('').length) }, lost: true } : {}
        return say(up.status, own ? { ...up.said, model: own.model, limit: own.limit } : { ...up.said, ...lost })
      }
      let b: Record<string, unknown>
      try { b = obj(JSON.parse(sent.toString('utf8') || '{}')) } catch { return say(400, { ok: false, error: 'the body must be JSON' }) }
      if (b.model === CLAUDE) {
        const up = await there('PUT', at, { model: CLAUDE })
        if (up.status === 200) await ask({ do: 'far-take', far: rid })
        return say(up.status, up.said)
      }
      const had = (await ask({ do: 'far-get', far: rid })).far?.mind ?? null
      const g = await ask({ do: 'far-give', far: rid, host, model: b.model, limit: b.limit })
      if (!g.ok || !g.far?.entry || !g.far.token) return say(g.status ?? 502, { ok: false, error: g.error ?? 'the helper failed' })
      const back = () => ask(had?.model ? { do: 'far-give', far: rid, host, model: had.model.id, limit: had.limit ?? undefined } : { do: 'far-take', far: rid })
      try {
        let up = await there('PUT', '/api/far', { creature: n, token: g.far.token, entry: g.far.entry })
        if (up.status === 404) up = { status: 409, said: { ok: false, error: 'that computer has to be updated before it can use a model of the house' } }
        if (up.status === 200) up = await there('PUT', at, { model: farModel(g.far.entry.id), ...(g.far.limit ? { limit: g.far.limit } : {}) })
        if (up.status !== 200) await back()
        try { o.log.append({ at: (o.clock ?? systemNow)(), wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'creature-model', creature: `${host}:${n}`, ok: up.status === 200, model: String(b.model).slice(0, 100) } }) } catch { /* it ran */ }
        return say(up.status, up.said)
      } catch (err) { await back(); throw err }
    } catch { return say(502, { ok: false, error: 'that host cannot be reached' }) }
  }

  const live = new LiveCanvases(o.clock ?? systemNow)
  /** Where a request says it comes from, when that is this app itself: its own word for where it is, which is what a frame's address is made of. */
  function fromHere(req: IncomingMessage): string | null {
    const origin = req.headers.origin ?? ''
    return /^https?:\/\/[\w.:-]+$/.test(origin) && new URL(origin).host === req.headers.host && plainHost(req.headers.host) ? origin : null
  }
  /** An address to run one version at, for this login and a short time. */
  async function runLive(req: IncomingMessage, res: ServerResponse, host: string | undefined, id: number, kind: string) {
    const say = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    const origin = fromHere(req)
    if (origin === null) return say(403, { ok: false, error: 'cross-origin request refused' })
    if (!root.authed(req)) return say(401, { error: 'login required' })
    const q = new URL(req.url!, 'http://keeper').searchParams, version = q.get('version') ?? ''
    if (kind === 'projects') return runPage(host, id, origin, q, say)
    if (!/^\d{1,16}$/.test(version)) return say(404, { ok: false, error: 'no such canvas' })
    const read = async (rel: string): Promise<Buffer | null> => {
      if (host === undefined) return await siteOf(id)?.canvasFile(version, rel) ?? null
      try {
        const r = await fed!.fed.request(host, 'GET', `/api/c/${id}/canvas/file?version=${version}&path=${encodeURIComponent(rel)}`, {})
        const data = await r.body()
        return r.status === 200 ? data : null
      } catch { return null }
    }
    if ((host !== undefined && !fed?.hosts.byId(host)) || !await read('index.html')) return say(404, { ok: false, error: 'no such canvas' })
    return say(200, { ok: true, url: live.give(origin, version, read) })
  }
  /** The same for a page in one of its folders, as it is now. It is as much a stranger's program as a canvas, and gets out as little. */
  async function runPage(host: string | undefined, id: number, origin: string, q: URLSearchParams, say: (status: number, body: unknown) => void) {
    const page = q.get('path') ?? 'index.html', none = () => say(404, { ok: false, error: 'no such page' })
    let project: string
    try { project = checkProject(q.get('project')); checkRel(page) } catch { return none() }
    if (!/\.html?$/i.test(page) || canvasPath(encodeURI(page)) !== page) return none()
    const read = async (rel: string): Promise<Buffer | null> => {
      try {
        checkRel(rel)
        if (host === undefined) return await siteOf(id)?.homeFile(project, rel) ?? null
        const r = await fed!.fed.request(host, 'GET', `/api/c/${id}/projects/file?project=${encodeURIComponent(project)}&path=${encodeURIComponent(rel)}`, {}), data = await r.body()
        return r.status === 200 ? data : null
      } catch { return null }
    }
    if ((host !== undefined && !fed?.hosts.byId(host)) || !await read(page)) return none()
    return say(200, { ok: true, url: live.give(origin, '1', read, page) })
  }

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    if (mtls) {
      const peer = (req.socket as TLSSocket).getPeerCertificate?.(true)
      const want = mtls.peer()
      if (!peer?.raw || !want || fingerprint(peer.raw) !== want) {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
        return void res.end('{"error":"not the paired observatory"}')
      }
      if (req.method === 'POST' && req.url === '/api/agent/forget') {
        mtls.forget()
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        return void res.end('{"ok":true}')
      }
    }
    const oops = (err: unknown) => { console.error('web: canvas', err); if (!res.headersSent) res.writeHead(500); res.end() }
    if (!mtls && /^\/canvas(\/|$)/.test(req.url ?? '')) return void live.answer(req, res).catch(oops)
    // a page an extension wrote itself: an address in the closed frame, for this login and a short time
    const xm = !mtls && req.method === 'POST' ? /^\/api\/looks\/([0-9a-f]{16})\/live$/.exec((req.url ?? '').split('?')[0]!) : null
    if (xm) {
      const say = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
      const origin = fromHere(req), dir = o.globalData ?? o.keeperData, page = new URL(req.url!, 'http://keeper').searchParams.get('page') ?? ''
      if (origin === null) return say(403, { ok: false, error: 'cross-origin request refused' })
      if (!root.authed(req)) return say(401, { error: 'login required' })
      if (!dir || !/\.html$/.test(page) || !pageFile(dir, xm[1]!, page)) return say(404, { ok: false, error: 'There is no such page.' })
      return say(200, { ok: true, url: live.give(origin, '1', async (rel) => pageFile(dir, xm[1]!, rel), page) })
    }
    const lm = !mtls && req.method === 'POST' ? LIVE.exec((req.url ?? '').split('?')[0]!) : null
    if (lm) return void runLive(req, res, lm[1], Number(lm[2] ?? 1), lm[3]!).catch(oops)
    const rm = fed ? REMOTE.exec(req.url ?? '') : null
    if (rm) return void proxy(req, res, rm).catch((err) => { console.error('web: proxy', err); if (!res.headersSent) { res.writeHead(502); res.end() } else res.end() })
    const m = SCOPED.exec(req.url ?? '')
    let site = root
    if (m) {
      const s = siteOf(Number(m[1]))
      if (!s) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        return void res.end(JSON.stringify({ error: 'no such creature' }))
      }
      site = s
      req.url = `/api${m[2] ?? ''}${m[3] ?? ''}`
    }
    site.route(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: wentWrong(err, 'internal error') }))
      } else res.end()
      console.error('web:', err)
    })
  }
  const server = mtls ? createHttpsServer({ key: mtls.key, cert: mtls.cert, ca: mtls.ca, requestCert: true, rejectUnauthorized: true }, handler) : createServer(handler)
  server.requestTimeout = SEND_MS
  // a paired computer behind a router calls the house and keeps the connection open for it (link.ts)
  if (fed?.fed.links && !mtls) server.on('upgrade', (req, socket, head) => fed.fed.links.upgrade(req, socket, head))

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address()
      telegram?.start()
      starts?.start()
      resolve({
        server,
        port: typeof addr === 'object' && addr ? addr.port : o.port,
        warm: () => {
          void root.resume()
          for (const { id } of list()) setImmediate(() => { try { siteOf(id)?.warm() } catch (err) { console.error('web: warm', id, err) } })
        },
        close: () => Promise.all([telegram?.close(), starts?.close(), evoflock?.close()]).then(() => new Promise<void>((done) => {
          for (const s of [root, ...sites.values()]) for (const r of s.streams) r.end()
          chat?.close()
          if (fed) { fed.fed.told = null; fed.fed.links?.close() }
          afar?.close()
          work?.close()
          whiteboards?.close()
          jobs?.close()
          server.close(() => done())
          server.closeAllConnections()
        })),
      })
    })
  })
}
