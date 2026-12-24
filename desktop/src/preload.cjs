// The bridge for the app's own pages. The observatory's page is loaded over the network and is given nothing of it;
// src/main.ts checks the sender of every call once more.
const { contextBridge, ipcRenderer } = require('electron')

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('desk', {
    call: (name, arg) => ipcRenderer.invoke('desk', name, arg),
    onState: (fn) => { ipcRenderer.on('state', (_e, state) => fn(state)) },
  })
}
