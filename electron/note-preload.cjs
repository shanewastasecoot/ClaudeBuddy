/**
 * Preload for the sticky-note window. On purpose, nothing here can carry the note's text anywhere:
 * the page can only say "tossed" or "never mind", with no arguments.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('noteApi', {
  toss: () => ipcRenderer.send('note:toss'),
  cancel: () => ipcRenderer.send('note:cancel'),
});
