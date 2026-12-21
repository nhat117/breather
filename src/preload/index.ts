import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

contextBridge.exposeInMainWorld('breather', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (cb: (s: unknown) => void) => {
    const fn = (_e: IpcRendererEvent, s: unknown) => cb(s)
    ipcRenderer.on('state', fn)
    return () => ipcRenderer.removeListener('state', fn)
  },
  action: (a: unknown) => ipcRenderer.invoke('action', a),
  setSettings: (patch: unknown) => ipcRenderer.invoke('settings:set', patch)
})
