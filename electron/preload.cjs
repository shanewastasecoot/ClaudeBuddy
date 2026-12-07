/**
 * Preload — the only bridge between the page (buddy.js) and the desktop shell (main.cjs).
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('buddyDesktop', {
  /** Promise of { displays, settings, pos, pomo }. */
  getInit: () => ipcRenderer.invoke('buddy:get-init'),
  /** Move the window so its top-left is at (x, y) in screen DIPs. */
  move: (x, y) => ipcRenderer.send('buddy:move', x, y),
  /** First frame is drawn and positioned: show the window. */
  ready: () => ipcRenderer.send('buddy:ready'),
  /** true = clicks pass through the window (cursor is not over the buddy). */
  setIgnore: (ignore) => ipcRenderer.send('buddy:ignore', ignore),
  savePos: (pos) => ipcRenderer.send('buddy:save-pos', pos),
  setSleeping: (sleeping) => ipcRenderer.send('buddy:sleeping', sleeping),
  showMenu: () => ipcRenderer.send('buddy:menu'),
  /** A line for input.log (only written when BUDDY_DEBUG is set). */
  log: (msg) => ipcRenderer.send('buddy:log', msg),
  setTrayIcon: (dataUrl) => ipcRenderer.send('buddy:tray-icon', dataUrl),
  /** cb(idleSeconds) every 2 s: system-wide time since the last key press or mouse move. */
  onIdle: (cb) => ipcRenderer.on('buddy:idle', (_e, s) => cb(s)),
  /** cb([{ id, wa: { x, y, width, height } }]) when monitors change. */
  onDisplays: (cb) => ipcRenderer.on('buddy:displays', (_e, d) => cb(d)),
  /** cb(state) whenever the pomodoro changes: { event, phase: off|focus|break|awaiting, endsAt, remaining, duration, paused, long, cycle, today, chime }. */
  onPomo: (cb) => ipcRenderer.on('buddy:pomo', (_e, s) => cb(s)),
  /** 'start' | 'pause' | 'resume' | 'skip' | 'stop' */
  pomo: (action) => ipcRenderer.send('buddy:pomo-action', action),
  /** cb({ type: 'wave' | 'nap' | 'wake' | 'settings', settings? }) from the menus. */
  onCommand: (cb) => ipcRenderer.on('buddy:command', (_e, c) => cb(c)),
  /** cb({ kind: claude|code|mail|chat|video|browse|meeting|other, proc, inTerminal }) when the foreground app changes. */
  onActivity: (cb) => ipcRenderer.on('buddy:activity', (_e, a) => cb(a)),
  /** cb({ event: start|done|needs|waiting|end, project, session, focused }) from Claude Code hooks. */
  onClaudeCode: (cb) => ipcRenderer.on('buddy:claude-code', (_e, c) => cb(c)),
  /** cb({ connected, rect (DIPs), inbox, core: idle|working, coreDone }) about once a second while CA/RE/TKR is open. */
  onCaretaker: (cb) => ipcRenderer.on('buddy:caretaker', (_e, c) => cb(c)),
  /** His status for CA/RE/TKR's readout and "$ buddy status". */
  setStatus: (st) => ipcRenderer.send('buddy:status', st),
  /** He's being bio-scanned: ask the console to show the report (stats feed it). */
  scanned: (stats) => ipcRenderer.send('buddy:scan', stats),
  /** cb(visible) when he's hidden/shown from the menu or tray (the window itself stays up). */
  onVisible: (cb) => ipcRenderer.on('buddy:visible', (_e, v) => cb(v)),
  /** cb({ x, y, inside }) ~20×/s while the cursor is over the window (window-relative DIPs), once more when it leaves. */
  onCursor: (cb) => ipcRenderer.on('buddy:cursor', (_e, c) => cb(c)),
  /** cb({ x, y }) a few times a second: the cursor anywhere on screen (screen DIPs), only while Xeno is out. */
  onPointer: (cb) => ipcRenderer.on('buddy:pointer', (_e, c) => cb(c)),
  /** Xeno's life cycle: { stage: egg | hug | burst | larva | young1 | young2 | null (grown), left: seconds of cursor ride left }. */
  setLife: (life) => ipcRenderer.send('buddy:life', life),
  /** The clinger leaps onto the cursor from { x, y } (screen DIPs), or with null is just there, and rides it. */
  hugStart: (from) => ipcRenderer.send('hug:start', from),
  /** 'convulse' (about to burst) | 'pop' (it bursts: onHugEnded follows) */
  hugMode: (mode) => ipcRenderer.send('hug:mode', mode),
  /** Take the clinger off the cursor (skipped, switched buddy). */
  hugStop: () => ipcRenderer.send('hug:stop'),
  /** cb({ x, y }): the larva burst out; where the pointer was (screen DIPs). */
  onHugEnded: (cb) => ipcRenderer.on('buddy:hug-ended', (_e, c) => cb(c)),
  // ---- desk tools
  /** cb({ text, title, level: info|warn|alert, sound, sticky, source }) when something POSTs to /notify. */
  onNotify: (cb) => ipcRenderer.on('buddy:notify', (_e, n) => cb(n)),
  /** cb({ id, text, late }) when a reminder goes off; cb({ id }) on onRemindCancel when it's done or snoozed from the menu. */
  onRemind: (cb) => ipcRenderer.on('buddy:remind', (_e, r) => cb(r)),
  onRemindCancel: (cb) => ipcRenderer.on('buddy:remind-cancel', (_e, r) => cb(r)),
  /** cb({ kind: note|reminder|copy|file|busy|error, label }): something you asked for got done (or didn't). */
  onCaptured: (cb) => ipcRenderer.on('buddy:captured', (_e, c) => cb(c)),
  /** You clicked him while a reminder was up: it's done. */
  remindAck: (id) => ipcRenderer.send('buddy:remind-ack', { id: String(id) }),
  /** Open the quick-capture box. */
  capture: () => ipcRenderer.send('buddy:capture'),
  /** Files dropped on him (File objects): main gets their paths and shows what he can do with them. Returns how many. */
  dropFiles: (files) => {
    const paths = [];
    for (const f of Array.from(files || [])) { try { const p = webUtils.getPathForFile(f); if (p) paths.push(p); } catch { /* not a real file */ } }
    if (paths.length) ipcRenderer.send('buddy:drop', paths);
    return paths.length;
  },
});
