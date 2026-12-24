import { app } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { desktopEntry } from './entry.ts'

/** Said to the app when the computer starts it: no window then, only the picture in the bar. */
export const HIDDEN = '--hidden'

const entryFile = (name = 'evoflock') => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', `${name}.desktop`)

/** Only an installed app can be started by the computer: from the source folder it would start a bare Electron. */
export const canStartWithComputer = (): boolean => app.isPackaged

export function startWithComputer(on: boolean): void {
  if (!canStartWithComputer()) return
  if (process.platform !== 'linux') { app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] }); return }
  rmSync(entryFile('wren'), { force: true }) // the app was called Wren
  const file = entryFile()
  if (!on) { rmSync(file, { force: true }); return }
  mkdirSync(join(file, '..'), { recursive: true })
  // an AppImage runs from a place that is gone after it: the file the person keeps is what to start
  writeFileSync(file, desktopEntry(process.env.APPIMAGE || process.execPath, HIDDEN))
}
/** An update may have given the program another name or place. A Mac finds it by itself. */
export const startStill = (on: boolean): void => { if (on && process.platform !== 'darwin') startWithComputer(true) }
export const startedByComputer = (): boolean =>
  process.argv.includes(HIDDEN) || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin)
