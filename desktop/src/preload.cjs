// The bridges into the pages. The app's own pages may ask for everything in CALLS of src/main.ts. The observatory's page
// comes over the network: it may read and change the choices about this app, and nothing else. No frame inside a page gets
// either, and src/main.ts checks the sender of every call once more.
const { contextBridge, ipcRenderer } = require('electron')

const mac = process.platform === 'darwin'
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('desk', {
    mac,
    call: (name, arg) => ipcRenderer.invoke('desk', name, arg),
    onState: (fn) => { ipcRenderer.on('state', (_e, state) => fn(state)) },
  })
} else if (/^https?:$/.test(location.protocol) && window === window.top) {
  const ask = async (name, arg) => {
    const r = await ipcRenderer.invoke('evoflock-app', name, arg)
    if (!r.ok) throw new Error(r.error)
    return r.value
  }
  contextBridge.exposeInMainWorld('wrenApp', {
    // on a Mac the window has no title bar: the page leaves room for the three buttons, which are gone in full screen
    mac,
    onFullScreen: (fn) => { ipcRenderer.on('evoflock-full', (_e, full) => fn(full)); ask('fullScreen').then(fn, () => {}) },
    read: () => ask('read'),
    set: (choices) => ask('set', choices),
    choosingKey: (on) => ask('choosingKey', on),
    lookForUpdate: () => ask('lookForUpdate'),
    addComputer: () => ask('addComputer'),
    getUpdate: () => ask('getUpdate'),
    updateHouse: () => ask('updateHouse'),
    // 'start', 'level' (0 to 1), 'stop' ({bytes, type}) or 'drop': the app records, for a house without https has no microphone
    record: (what) => ask('record', what),
    // 'state', 'bring' (fetches once what writes down speech), or a sound of 16,000 numbers a second: gives its words
    speech: (what) => ask('speech', what),
    // {do: 'state' | 'start' | 'cancel' | 'end' | 'read' | 'publish' | 'drop' | 'change' | 'off', …}: what is public on evoflock.com
    publish: (what) => ask('publish', what),
    houseErased: () => ask('houseErased'),
    onChange: (fn) => {
      const heard = (_e, state) => fn(state)
      ipcRenderer.on('evoflock-app', heard)
      return () => { ipcRenderer.off('evoflock-app', heard) }
    },
  })
}
