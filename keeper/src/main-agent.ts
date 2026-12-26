import { hostname } from 'node:os'
import { join } from 'node:path'
import { startWeb } from './web.ts'
import { userEntry } from './main-sensors.ts'
import { localWeb } from './local-web.ts'
import { agentTls, forgetAgent, pairAgent, readAgent, startBoardProxy } from './agent.ts'
import { creatureOfToken } from './board-tokens.ts'
import { startDoor } from './far-door.ts'
import { keepLinks } from './link.ts'
import { DOOR } from './far.ts'
import { nameReader, rootsFromEnv } from './names.ts'
import { peopleHere } from './chat-serve.ts'
import { systemNow } from './clock.ts'

// A host agent: this machine's creatures, shown to the observatory it is paired with over mutual TLS, and the
// observatory's board for its creatures. `main-agent.ts pair` pairs it (the code comes on stdin, never as an argument).
const keeperData = process.env.KEEPER_DATA
const creatureData = process.env.CREATURE_DATA
if (!keeperData || !creatureData) {
  console.error('KEEPER_DATA and CREATURE_DATA must be set')
  process.exit(1)
}
const dir = join(keeperData, 'agent')

if (process.argv[2] === 'pair') {
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
  const observatory = arg('observatory'), url = arg('url')
  let code = ''
  for await (const c of process.stdin) code += c
  code = code.trim()
  if (!observatory || !url || !code) {
    console.error('usage: echo <code> | main-agent.ts pair --observatory http://observatory:8080 --url https://this-host:8444 [--name name]')
    process.exit(2)
  }
  try {
    const st = await pairAgent(dir, { observatory, code, url, name: arg('name') ?? hostname() })
    console.log(`paired with ${st.observatory} as ${st.hostId}`)
    process.exit(0)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}

// not paired yet: wait for it (systemd restarts the agent after pairing, too)
while (!agentTls(dir)) await new Promise((r) => setTimeout(r, 5000))
const tls = agentTls(dir)!

let creatureUid: number
try { creatureUid = userEntry('/etc/passwd', process.env.CREATURE_USER || 'creature').uid } catch (err) {
  console.error(String(err))
  process.exit(1)
}

const web = await startWeb({
  port: Number(process.env.AGENT_PORT ?? 8444),
  host: process.env.AGENT_HOST ?? '0.0.0.0',
  passwordHash: '',
  ...localWeb({ keeperData, creatureData, socketPath: process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock', creatureUid }),
  // one board, the observatory's: this host keeps none
  boardDb: undefined,
  mtls: {
    ...tls,
    peer: () => readAgent(dir)?.clientFingerprint ?? null,
    // unpaired: forget it, and start again waiting for a pairing
    forget: () => { forgetAgent(dir); setTimeout(() => process.exit(0), 200) },
  },
})
const board = await startBoardProxy({
  dir, port: Number(process.env.BOARD_PORT ?? 8090), host: process.env.BOARD_HOST ?? '0.0.0.0',
  creatureOf: creatureOfToken(keeperData), nameOf: nameReader(rootsFromEnv(keeperData), creatureData), lifeOf: peopleHere(rootsFromEnv(keeperData), creatureData, true, systemNow).life,
})
// what its creatures have in the house: their models and connections there (far.ts)
const door = await startDoor({ dir, port: Number(process.env.FAR_DOOR_PORT ?? new URL(DOOR).port) })
// where the house can't reach this computer, it uses connections that are opened from here: each is taken as if it had come in
const links = keepLinks({ state: () => readAgent(dir), tls: () => agentTls(dir), give: (s) => web.server.emit('connection', s), log: (line) => console.log(`agent: ${line}`) })
console.log(`agent ${readAgent(dir)!.hostId} listening on ${web.port}, the board for its creatures on ${board.port}, the door to the house on ${door.port}`)
process.on('SIGTERM', () => { links.close(); void Promise.all([web.close(), board.close(), door.close()]).then(() => process.exit(0)) })
