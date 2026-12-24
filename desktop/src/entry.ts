/** One argument of an Exec line, as the desktop entry specification quotes it. */
const quoted = (s: string) => `"${s.replace(/[\\"`$]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')}"`
/** The file by which a Linux desktop starts a program at login. */
export const desktopEntry = (program: string, argument: string): string =>
  `[Desktop Entry]\nType=Application\nName=Evoflock\nComment=Who is awake, and a place to write to them\nExec=${quoted(program)} ${argument}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`
