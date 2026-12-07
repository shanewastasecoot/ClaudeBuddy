/**
 * Preload for the clinger's cursor window (hug.html): it only ever hears what to draw.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hugDesktop', {
  /** cb('leap' | 'grip' | 'convulse' | 'pop' | 'off') */
  onMode: (cb) => ipcRenderer.on('hug:mode', (_e, m) => cb(String(m))),
});
