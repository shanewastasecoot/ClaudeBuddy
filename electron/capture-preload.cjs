/**
 * Preload for the quick-capture window: it can ask what some text would be (note or reminder, and when), save it,
 * or close. Nothing else.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('captureApi', {
  /** Promise of { kind: 'empty' | 'note' | 'reminder' | 'need-time', label }. */
  parse: (text) => ipcRenderer.invoke('capture:parse', String(text).slice(0, 2000)),
  save: (text) => ipcRenderer.send('capture:save', String(text).slice(0, 2000)),
  cancel: () => ipcRenderer.send('capture:cancel'),
  /** cb({ text }) when the window opens (or is opened again from a hotkey). */
  onInit: (cb) => ipcRenderer.on('capture:init', (_e, s) => cb(s)),
  /** cb(message) if saving didn't work. */
  onError: (cb) => ipcRenderer.on('capture:error', (_e, m) => cb(String(m))),
});
