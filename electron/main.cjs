/**
 * Electron main process — the desktop shell around the buddy.
 *
 * The buddy lives in a small transparent, frameless, always-on-top window that the
 * page moves around the screen itself (buddy.js decides where he walks; this file
 * just calls setBounds). Clicks pass through the window except when the cursor is
 * over the buddy's own pixels — the page tells us which via 'buddy:ignore'.
 *
 * Also owns: settings file, tray icon + menu, right-click menu, system idle time
 * (so he naps when you step away), monitor layout, and "start with Windows".
 */
const { app, BrowserWindow, Tray, Menu, Notification, powerMonitor, ipcMain, nativeImage, screen, globalShortcut, clipboard, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const desk = require('./desk.cjs');

const ROOT = path.join(__dirname, '..');
const WIN_W = 160; // keep in sync with buddy.js
const WIN_H = 150;
const DEFAULTS = {
  pos: null, stayPut: false, napWhenAway: true, startAtLogin: false,
  pomoFocus: 25, pomoShort: 5, pomoLong: 15, pomoChime: true, pomoNotify: true, pomoDay: '', pomoToday: 0,
  reactToApps: true, ccAlerts: true, ccSound: true, stretchMins: 50, waterMins: 75,
  caretakerLink: true, trackerBeeps: true, muted: false,
  character: 'claude', // which buddy is out: claude (the crab) | wick (the flame) | kami (the paper frog) | xeno (the alien)
  wick3d: false, // draw Wick as a little 3D flame (WebGL) instead of pixel art
  excite: 'rarely', // how often Wick gets excited and zooms around: off | rarely | sometimes | often
  xenoEgg: false, // Xeno starts each launch as an egg (his life cycle; see buddy.js)
  hugMinutes: 5,  // how long the clinger rides your cursor: 1 | 5 | 10
  xenoNoises: true, // Xeno's ambient noises: chittering, breathing when you're close, clanking about in the vents
  // desk tools
  reminders: [],      // [{ id, at (ms), text, created }]: kept across restarts; missed ones fire when he starts up
  inboxFile: null,    // where quick notes go (null: Documents\Buddy Inbox.md)
  vault: null,        // an Obsidian vault folder: when set, each note is its own file in <vault>\Inbox instead
  dropFolder: null,   // the last folder you moved dropped files to ("Move to <it>" in the drop menu)
  hotkeys: true,      // Ctrl+Alt+N quick note, Ctrl+Alt+R reminder, Ctrl+Alt+V clipboard history
  clipHistory: true,  // remember the last 10 things you copied (in memory only, never saved)
  notifyToasts: true, // Windows notifications for reminders, /notify alerts and long messages
  life: null,     // where his life cycle is, so a restart picks it up: { stage: 'egg' | 'hug', left: seconds }
};
const CHARACTERS = [['claude', 'Claude (the crab)'], ['wick', 'Wick (the flame)'], ['kami', 'Kami (the paper frog)'], ['xeno', 'Xeno (the alien)']];
const CC_PORT = 47823; // Claude Code hooks POST here (127.0.0.1 only); see README
const LONG_EVERY = 4; // long break after this many focus sessions
const MINUTE = Number(process.env.BUDDY_MINUTE_MS) || 60000; // dev aid: shrink minutes to test the pomodoro quickly

let win = null;
let tray = null;
let settings = { ...DEFAULTS };
let sleeping = false;
let locked = false;
let saveTimer = null;

const settingsFile = () => path.join(app.getPath('userData'), 'buddy-settings.json');

function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    settings = { ...DEFAULTS };
  }
}

function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
      fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    } catch {
      /* settings are a convenience; never crash over them */
    }
  }, 300);
}

const pageSettings = () => ({
  stayPut: settings.stayPut, napWhenAway: settings.napWhenAway, reactToApps: settings.reactToApps,
  ccAlerts: settings.ccAlerts, ccSound: settings.ccSound, stretchMins: settings.stretchMins, waterMins: settings.waterMins,
  caretakerLink: settings.caretakerLink, trackerBeeps: settings.trackerBeeps, muted: settings.muted,
  character: CHARACTERS.some(([id]) => id === settings.character) ? settings.character : 'claude',
  wick3d: !!settings.wick3d,
  excite: ['off', 'rarely', 'sometimes', 'often'].includes(settings.excite) ? settings.excite : 'rarely',
  xenoEgg: !!settings.xenoEgg,
  hugMinutes: [1, 5, 10].includes(settings.hugMinutes) ? settings.hugMinutes : 5,
  xenoNoises: settings.xenoNoises !== false,
  life: settings.life && typeof settings.life === 'object' && ['egg', 'hug'].includes(settings.life.stage) ? settings.life : null,
  hugSecs: Number(process.env.BUDDY_HUG_SECS) || 0, // dev aids: a short cursor ride / quick growth spurts
  growSecs: Number(process.env.BUDDY_GROW_SECS) || 0,
});
const displays = () => screen.getAllDisplays().map((d) => ({ id: d.id, wa: d.workArea, b: d.bounds, primary: d.id === screen.getPrimaryDisplay().id }));
const send = (channel, data) => win && !win.isDestroyed() && win.webContents.send(channel, data);

function applyLoginItem() {
  const options = { openAtLogin: !!settings.startAtLogin };
  if (!app.isPackaged) {
    options.path = process.execPath;
    options.args = [ROOT];
  }
  try {
    app.setLoginItemSettings(options);
  } catch {
    /* not supported here */
  }
}

function setSetting(key, value) {
  settings[key] = typeof value === 'number' ? value : !!value;
  if (key === 'startAtLogin') applyLoginItem();
  if (key === 'hotkeys') applyHotkeys();
  if (key === 'clipHistory' && !settings.clipHistory) { clipHist = []; clipLast = null; }
  saveSettings();
  refreshMenus();
  send('buddy:command', { type: 'settings', settings: pageSettings() });
}

/** For settings that are one of a few named choices (setSetting only does numbers and on/off). */
function setChoice(key, value) {
  settings[key] = value;
  saveSettings();
  refreshMenus();
  send('buddy:command', { type: 'settings', settings: pageSettings() });
}

function setCharacter(id) {
  if (!CHARACTERS.some(([c]) => c === id) || settings.character === id) return;
  settings.character = id;
  saveSettings();
  refreshMenus();
  send('buddy:command', { type: 'settings', settings: pageSettings() });
}

// ------------------------------------------------------------------ pomodoro
// The timer lives here (not in the page) so it keeps time, notifies and updates the tray
// even while he's hidden. Phases: off -> focus -> break -> awaiting (you click him) -> focus ...
const pomo = { phase: 'off', endsAt: 0, remaining: 0, duration: 0, paused: false, long: false, cycle: 0 };

const today = () => new Date().toLocaleDateString('en-CA');
const todayCount = () => (settings.pomoDay === today() ? settings.pomoToday : 0);
const pomoLeft = () => (pomo.paused ? pomo.remaining : Math.max(0, pomo.endsAt - Date.now()));
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const phaseName = () => (pomo.phase === 'focus' ? 'Focus' : pomo.long ? 'Long break' : 'Break');

function pomoState(event) {
  return {
    event, phase: pomo.phase, endsAt: pomo.endsAt, remaining: pomoLeft(), duration: pomo.duration,
    paused: pomo.paused, long: pomo.long, cycle: pomo.cycle, longEvery: LONG_EVERY, today: todayCount(), chime: settings.pomoChime,
  };
}

function updateTooltip() {
  if (!tray) return;
  const active = pomo.phase === 'focus' || pomo.phase === 'break';
  tray.setToolTip(
    active ? `Claude Buddy — ${phaseName()} ${mmss(pomoLeft())}${pomo.paused ? ' (paused)' : ''}`
      : pomo.phase === 'awaiting' ? 'Claude Buddy — break over, click him to start the next focus' : 'Claude Buddy'
  );
}

function pushPomo(event) {
  send('buddy:pomo', pomoState(event));
  refreshMenus();
  updateTooltip();
}

function notify(title, body) {
  if (!settings.pomoNotify) return;
  try {
    if (Notification.isSupported()) new Notification({ title, body, silent: settings.pomoChime || settings.muted }).show();
  } catch {
    /* he still tells you himself */
  }
}

function beginPhase(phase, minutes, event) {
  Object.assign(pomo, { phase, duration: minutes * MINUTE, endsAt: Date.now() + minutes * MINUTE, paused: false, remaining: 0 });
  pushPomo(event);
}

function pomoStart() {
  pomo.long = false;
  beginPhase('focus', settings.pomoFocus, 'focus-start');
}

function pomoFocusDone(skipped) {
  if (!skipped) {
    if (settings.pomoDay !== today()) { settings.pomoDay = today(); settings.pomoToday = 0; }
    settings.pomoToday++;
    saveSettings();
    pomo.cycle++;
  }
  pomo.long = !skipped && pomo.cycle >= LONG_EVERY;
  if (pomo.long) pomo.cycle = 0;
  const mins = pomo.long ? settings.pomoLong : settings.pomoShort;
  beginPhase('break', mins, 'focus-end');
  if (!skipped) notify('Focus done!', pomo.long ? `That's ${LONG_EVERY} in a row. Take a ${mins}-minute break.` : `Nice work. Take a ${mins}-minute break.`);
}

function pomoBreakDone() {
  Object.assign(pomo, { phase: 'awaiting', endsAt: 0, paused: false, remaining: 0 });
  pushPomo('break-end');
  notify("Break's over", 'Click your buddy when you are ready for the next focus.');
}

function pomoPause() {
  if (pomo.paused || (pomo.phase !== 'focus' && pomo.phase !== 'break')) return;
  pomo.remaining = pomoLeft();
  pomo.paused = true;
  pushPomo('paused');
}

function pomoResume() {
  if (!pomo.paused) return;
  pomo.endsAt = Date.now() + pomo.remaining;
  pomo.paused = false;
  pushPomo('resumed');
}

function pomoSkip() {
  if (pomo.phase === 'focus') pomoFocusDone(true);
  else if (pomo.phase === 'break') pomoStart();
}

function pomoStop() {
  Object.assign(pomo, { phase: 'off', endsAt: 0, paused: false, remaining: 0, cycle: 0, long: false });
  pushPomo('stopped');
}

function pomoAction(action) {
  ({ start: pomoStart, pause: pomoPause, resume: pomoResume, skip: pomoSkip, stop: pomoStop })[action]?.();
}

function setPomoSetting(key, value) {
  settings[key] = value;
  saveSettings();
  refreshMenus();
  if (key === 'pomoChime') send('buddy:pomo', pomoState('settings'));
}

let ticks = 0;
function pomoTick() {
  if ((pomo.phase === 'focus' || pomo.phase === 'break') && !pomo.paused && Date.now() >= pomo.endsAt) {
    if (pomo.phase === 'focus') pomoFocusDone(false);
    else pomoBreakDone();
  }
  updateTooltip();
  if (++ticks % 20 === 0 && pomo.phase !== 'off') refreshMenus(); // keeps "n min left" fresh in the tray menu
}

function pomoMenu() {
  const items = [];
  const active = pomo.phase === 'focus' || pomo.phase === 'break';
  if (!active) {
    items.push({ label: `Start focus (${settings.pomoFocus} min)`, click: pomoStart });
  } else {
    const mins = Math.ceil(pomoLeft() / MINUTE);
    items.push({ label: `${phaseName()}: ${mins} min left${pomo.paused ? ' (paused)' : ''}`, enabled: false });
    items.push(pomo.paused ? { label: 'Resume', click: pomoResume } : { label: 'Pause', click: pomoPause });
    items.push({ label: pomo.phase === 'focus' ? 'Skip to break' : 'Skip break', click: pomoSkip });
  }
  if (pomo.phase !== 'off') items.push({ label: 'Stop pomodoro', click: pomoStop });
  const radio = (key, values) => values.map((m) => ({ label: `${m} min`, type: 'radio', checked: settings[key] === m, click: () => setPomoSetting(key, m) }));
  items.push({
    label: 'Pomodoro settings',
    submenu: [
      { label: 'Focus length', submenu: radio('pomoFocus', [15, 20, 25, 30, 45, 50]) },
      { label: 'Short break', submenu: radio('pomoShort', [3, 5, 10]) },
      { label: `Long break (every ${LONG_EVERY})`, submenu: radio('pomoLong', [10, 15, 20, 30]) },
      { type: 'separator' },
      { label: 'Chime', type: 'checkbox', checked: settings.pomoChime, click: (i) => setPomoSetting('pomoChime', i.checked) },
      { label: 'Windows notifications', type: 'checkbox', checked: settings.pomoNotify, click: (i) => setPomoSetting('pomoNotify', i.checked) },
    ],
  });
  const n = todayCount();
  if (n) items.push({ label: `${n} focus session${n > 1 ? 's' : ''} today`, enabled: false });
  return items;
}

// ------------------------------------------------------------------ what you're doing
// activity.ps1 runs hidden and reports the foreground app + title + who's using the mic. Here that becomes a coarse
// "kind" the page reacts to; titles never leave this process.
const lower = (list) => new Set(list.map((s) => s.toLowerCase()));
const APPS = {
  claude: lower(['claude']),
  code: lower(['Code', 'Cursor', 'devenv', 'idea64', 'pycharm64', 'rider64', 'sublime_text', 'notepad++', 'WindowsTerminal', 'pwsh', 'powershell', 'cmd', 'mintty', 'wezterm-gui', 'alacritty']),
  mail: lower(['OUTLOOK', 'olk', 'thunderbird', 'HxOutlook']),
  chat: lower(['Slack', 'ms-teams', 'Teams', 'Discord', 'Telegram', 'WhatsApp']),
  browser: lower(['msedge', 'chrome', 'firefox', 'brave', 'opera', 'vivaldi', 'arc']),
};
const TERMINALS = lower(['WindowsTerminal', 'Code', 'Cursor', 'pwsh', 'powershell', 'cmd', 'mintty', 'wezterm-gui', 'alacritty', 'idea64', 'pycharm64']);
const MEETING_TITLE = /\b(meeting|call|huddle)\b/i;
const VIDEO_TITLE = /youtube|netflix|twitch|prime video|disney\+|vimeo|crave/i;

let activity = { kind: 'other', proc: '', inTerminal: false };
let watcher = null;
let watcherFails = 0;
let quitting = false;

function classify({ proc = '', title = '', mic = '' }) {
  const p = proc.toLowerCase();
  if (title === 'CA/RE/TKR' && p.startsWith('python')) return 'caretaker'; // the ship's computer (IT-Toolkit console)
  // the mic is the best "you're on a call" signal; Claude's own voice mode doesn't count
  const onCall = (mic && !/claude/i.test(mic)) || ((p === 'ms-teams' || p === 'teams' || p === 'zoom' || p === 'slack') && MEETING_TITLE.test(title));
  if (onCall) return 'meeting';
  if (APPS.claude.has(p)) return 'claude';
  if (APPS.code.has(p)) return 'code';
  if (APPS.mail.has(p)) return 'mail';
  if (APPS.chat.has(p)) return 'chat';
  if (APPS.browser.has(p)) return VIDEO_TITLE.test(title) ? 'video' : 'browse';
  return 'other';
}

function onForeground(a) {
  if (process.env.BUDDY_TEST === 'mail') return; // the test pins "Outlook"; ignore real switches
  if (a.title === 'Claude Buddy') return; // his own window (right-click menu) — keep whatever came before
  const next = { kind: classify(a), proc: a.proc || '', inTerminal: TERMINALS.has((a.proc || '').toLowerCase()) };
  if (next.kind === activity.kind && next.inTerminal === activity.inTerminal && next.proc === activity.proc) return;
  activity = next;
  send('buddy:activity', activity);
  // BUDDY_DEBUG=1 logs each change (kind + process name only, no titles) to activity.log in the settings folder
  if (process.env.BUDDY_DEBUG) {
    try { fs.appendFileSync(path.join(app.getPath('userData'), 'activity.log'), `${new Date().toLocaleTimeString()} ${next.kind} ${next.proc}\n`); } catch { /* debug only */ }
  }
}

function startActivityWatcher() {
  if (quitting || process.platform !== 'win32') return;
  let script;
  try {
    script = `$ParentPid = ${process.pid}\n` + fs.readFileSync(path.join(__dirname, 'activity.ps1'), 'utf8');
  } catch {
    return;
  }
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let buf = '';
  watcher.stdout.setEncoding('utf8');
  watcher.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('{')) {
        try { watcherFails = 0; onForeground(JSON.parse(line)); } catch { /* partial or odd line */ }
      }
    }
  });
  watcher.on('error', () => {});
  watcher.on('exit', () => {
    watcher = null;
    if (quitting) return;
    watcherFails++;
    setTimeout(startActivityWatcher, Math.min(60000, 3000 * watcherFails));
  });
}

// ------------------------------------------------------------------ Claude Code
// Hooks in ~/.claude/settings.json pipe their JSON input here with curl (see README). Only 127.0.0.1 is bound.
function onClaudeCode(h) {
  if (!settings.ccAlerts || !h || typeof h !== 'object') return;
  const ev = h.hook_event_name;
  let event = { UserPromptSubmit: 'start', Stop: 'done', SessionEnd: 'end' }[ev];
  if (ev === 'Notification') event = /permission/i.test(String(h.message || '')) ? 'needs' : 'waiting';
  if (!event) return;
  const project = (h.cwd ? path.basename(String(h.cwd)) : '') || 'claude';
  send('buddy:claude-code', {
    event,
    project: project.length > 22 ? project.slice(0, 21) + '…' : project,
    session: String(h.session_id || '').slice(0, 64),
    focused: activity.inTerminal, // you're already looking at a terminal/editor: keep it low-key
  });
}

// ------------------------------------------------------------------ CA/RE/TKR (IT-Toolkit console) link
// The console's Python (it_toolkit/services/buddy_link.py) POSTs /caretaker/sync about once a second with its window
// rectangle (physical pixels), inbox count and CORE state; the reply carries his status and queued events (bio-scan).
// /caretaker/command carries "$ buddy <order>" from the console prompt. 127.0.0.1 only, like the Claude Code hooks.
let caretaker = { lastSeen: 0, connected: false, rect: null, inbox: 0, core: 'idle', coreDone: 0 };
let caretakerEvents = [];
let buddyStatus = { state: 'ON DECK' };
let hidden = false; // "Hide" from the menu/tray (see toggleVisible)

const ORDERS = {
  patrol: ['patrol', 'CREW PET DISPATCHED. PATROLLING THE SECTOR.'],
  scan: ['scan', 'BIO-SCAN REQUESTED. HOLD STILL, SPECIMEN.'],
  sleep: ['nap', 'CREW PET ENTERING HYPERSLEEP.'],
  wake: ['wake', 'WAKE SIGNAL SENT.'],
  hi: ['wave', 'CREW PET WAVES BACK.'],
};

function caretakerPush() {
  send('buddy:caretaker', { connected: caretaker.connected, rect: caretaker.rect, inbox: caretaker.inbox, core: caretaker.core, coreDone: caretaker.coreDone });
}

function onCaretakerSync(s) {
  let rect = null;
  const r = s && s.rect;
  if (r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 50 && r.height > 50) {
    try { rect = screen.screenToDipRect(null, { x: r.x, y: r.y, width: r.width, height: r.height }); } catch { rect = r; }
  }
  const was = caretaker.connected;
  caretaker = {
    lastSeen: Date.now(), connected: true, rect,
    inbox: Math.max(0, Number(s.inbox) || 0), core: s.core === 'working' ? 'working' : 'idle', coreDone: Number(s.core_done) || 0,
  };
  caretakerPush();
  if (!was) refreshMenus();
  return { ok: true, buddy: { ...buddyStatus, hidden }, events: caretakerEvents.splice(0) };
}

function onCaretakerCommand(c) {
  const order = String((c && c.cmd) || 'status').trim().toLowerCase();
  if (order === 'status' || order === '') return { ok: true, status: { ...buddyStatus, hidden } };
  if (order === 'help') return { ok: true, reply: 'ORDERS: STATUS, PATROL, SCAN, SLEEP, WAKE, HI.' };
  const o = ORDERS[order];
  if (!o) return { ok: false, error: `UNKNOWN ORDER "${order.toUpperCase()}". TRY: STATUS, PATROL, SCAN, SLEEP, WAKE, HI.` };
  if (hidden) return { ok: false, error: 'CREW PET IS STOWED (HIDDEN). BRING HIM BACK FROM HIS TRAY ICON.' };
  send('buddy:command', { type: o[0], from: 'caretaker' });
  return { ok: true, reply: o[1] };
}

setInterval(() => { // lost contact: the console closed or stopped syncing
  if (caretaker.connected && Date.now() - caretaker.lastSeen > 4000) {
    caretaker = { ...caretaker, connected: false, rect: null, core: 'idle' };
    caretakerPush();
    refreshMenus();
  }
}, 1000);

function readJson(req, cb) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => {
    body += c;
    if (body.length > 256 * 1024) req.destroy();
  });
  req.on('end', () => {
    let data = null;
    try { data = JSON.parse(body || '{}'); } catch { /* not JSON */ }
    cb(data);
  });
}

function reply(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(obj ? JSON.stringify(obj) : '');
}

/** The raw body (capped), for endpoints that take plain text as well as JSON. */
function readBody(req, cb) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => {
    body += c;
    if (body.length > 64 * 1024) { body = ''; req.destroy(); }
  });
  req.on('end', () => cb(body));
}

/**
 * Anything with an Origin (or Sec-Fetch-Site) header came from a web page: a site you visit could otherwise POST to
 * localhost and make him say things, or write in your inbox. Scripts and curl don't send them.
 */
const fromBrowser = (req) => !!(req.headers.origin || req.headers['sec-fetch-site']);

function startClaudeCodeListener() {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST') return reply(res, 404);
    // desk tools: anything on your machine can make him speak up, set a reminder or add to the inbox
    if (req.url === '/notify' || req.url === '/remind' || req.url === '/note') {
      if (fromBrowser(req)) return reply(res, 403, { ok: false, error: 'not from a browser' });
      if (!httpLimit()) return reply(res, 429, { ok: false, error: 'slow down' });
      return readBody(req, (body) => {
        const out = req.url === '/notify' ? httpNotify(body) : req.url === '/remind' ? httpRemind(body) : httpNote(body);
        reply(res, out.ok ? (req.url === '/notify' ? 202 : 200) : 400, out);
      });
    }
    if (req.url === '/claude-code') {
      return readJson(req, (data) => {
        reply(res, 204);
        if (data) onClaudeCode(data);
      });
    }
    if (req.url === '/caretaker/sync' || req.url === '/caretaker/command') {
      return readJson(req, (data) => {
        if (!settings.caretakerLink) return reply(res, 503, { ok: false, error: 'CREW PET LINK IS SWITCHED OFF IN HIS MENU.' });
        if (!data) return reply(res, 400, { ok: false, error: 'bad request' });
        reply(res, 200, req.url === '/caretaker/sync' ? onCaretakerSync(data) : onCaretakerCommand(data));
      });
    }
    return reply(res, 404);
  });
  server.on('error', () => { /* port taken: Claude Code alerts just won't arrive */ });
  server.listen(CC_PORT, '127.0.0.1');
}

// ------------------------------------------------------------------ desk tools
// Things he does for you: speaks up when a script POSTs to /notify, keeps reminders ("remind me at 3 to…"), takes
// quick notes into a markdown inbox, remembers what you copied, and does something with files dropped on him.
const httpLimit = desk.limiter(20, 10000);
const recentNotes = []; // the last few /notify messages, for the menu (memory only)
let pageReady = false;  // reminders wait for the page, so a missed one isn't fired into the void at start-up
const firing = new Map(); // reminders that have gone off and are waiting for you to click him: id -> { id, text }

/** A Windows notification. sound: let Windows play its sound (when he can't make his own: hidden, or muted page). */
function toast(title, body, sound = false) {
  if (!settings.notifyToasts) return;
  try {
    if (Notification.isSupported()) new Notification({ title, body, silent: !sound || settings.muted }).show();
  } catch { /* he still tells you himself */ }
}
const timeShort = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function onNotify(n) {
  recentNotes.unshift({ ...n, t: Date.now() });
  if (recentNotes.length > 15) recentNotes.length = 15;
  // a Windows notification too: when asked, for alerts, for anything too long for his bubble, or while he's hidden
  if (n.toast ?? (n.level === 'alert' || n.text.length > 90 || hidden)) toast(n.title || n.source || 'Claude Buddy', n.text, n.sound && hidden);
  send('buddy:notify', n);
  refreshMenus();
}
function httpNotify(body) {
  const n = desk.readNotify(body);
  if (n.error) return { ok: false, error: n.error };
  onNotify(n);
  return { ok: true };
}

// ---- reminders
const reminders = () => (Array.isArray(settings.reminders) ? settings.reminders : []).filter((r) => r && Number.isFinite(r.at) && typeof r.text === 'string');
function addReminder(at, text) {
  const r = { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: +at, text: desk.clean(text, 200) || 'Reminder', created: Date.now() };
  settings.reminders = [...reminders(), r].sort((a, b) => a.at - b.at);
  saveSettings();
  refreshMenus();
  return r;
}
function removeReminder(id) {
  settings.reminders = reminders().filter((r) => r.id !== id);
  saveSettings();
  refreshMenus();
}
/**
 * Every second: anything due goes off (late = it was missed while he wasn't running). One that's gone off stays
 * saved (marked fired) until you click him or pick Done, so quitting mid-nag doesn't lose it: it goes off again
 * next time he starts.
 */
function remindTick() {
  if (!pageReady) return;
  const t = Date.now();
  let changed = false;
  for (const r of reminders()) {
    if (r.at > t || firing.has(r.id)) continue;
    const late = r.fired || t - r.at > 120000;
    r.fired = true;
    changed = true;
    firing.set(r.id, { id: r.id, text: r.text });
    send('buddy:remind', { id: r.id, text: r.text, late });
    toast(late ? '⏰ Missed reminder' : '⏰ Reminder', r.text, hidden);
  }
  if (changed) { saveSettings(); refreshMenus(); }
}
/** Done with a reminder that went off (from his menu, or you clicked him), or snooze it for some minutes. */
function settleReminder(id, snoozeMin) {
  const r = firing.get(id);
  if (!r) return;
  firing.delete(id);
  removeReminder(id);
  if (!snoozeMin && vaultDir() && fs.existsSync(vaultDir())) {
    const d = new Date();
    try { desk.appendDaily(vaultDir(), `- [x] ${d.toTimeString().slice(0, 5)} ⏰ ${r.text}`, d); } catch { /* the reminder's still done */ }
  }
  send('buddy:remind-cancel', { id });
  if (snoozeMin) {
    addReminder(Date.now() + snoozeMin * 60000, r.text);
    send('buddy:captured', { kind: 'reminder', label: `⏰ snoozed ${snoozeMin} min ✓` });
  }
  refreshMenus();
}
/** /remind: { text: "in 10 min check the build" } or plain text; or { text, at: ISO time or ms }. */
function httpRemind(body) {
  let d = null;
  if (/^\s*\{/.test(body)) { try { d = JSON.parse(body); } catch { return { ok: false, error: 'bad JSON' }; } } else d = { text: body };
  const text = desk.clean(d && d.text, 300);
  if (!text) return { ok: false, error: 'send text, e.g. "in 20 min check the build"' };
  let at, what;
  if (d.at != null) {
    at = new Date(typeof d.at === 'number' ? d.at : String(d.at));
    if (!Number.isFinite(+at) || at <= Date.now()) return { ok: false, error: '"at" must be a time in the future' };
    what = text;
  } else {
    const r = desk.parseReminder(text);
    if (r.error) return { ok: false, error: r.error };
    at = r.at; what = r.what;
  }
  const r = addReminder(at, what);
  send('buddy:captured', { kind: 'reminder', label: `⏰ ${desk.whenLabel(at)} ✓` });
  return { ok: true, id: r.id, at: new Date(r.at).toISOString(), label: desk.whenLabel(at), text: r.text };
}

// ---- the inbox
const inboxPath = () => settings.inboxFile || path.join(app.getPath('documents'), 'Buddy Inbox.md');
/** The Obsidian vault folder notes go to, or null (then they go to the inbox file). */
const vaultDir = () => (typeof settings.vault === 'string' && settings.vault ? settings.vault : null);
/** Where a note lands, for messages: the vault's Inbox folder, or the inbox file. */
const noteTarget = () => (vaultDir() ? path.join(vaultDir(), 'Inbox') : inboxPath());
/** A note: its own file in the vault (linked from today's daily note), or a line in the inbox file. Returns the file. */
function addToInbox(text) {
  const v = vaultDir();
  if (!v) { desk.appendInbox(inboxPath(), text); return inboxPath(); }
  // never quietly write somewhere else: a vault on a drive that's gone should say so
  if (!fs.existsSync(v)) throw Object.assign(new Error(`vault folder not found: ${v}`), { code: 'vault folder not found' });
  return desk.vaultNote(v, text);
}
/** Open a file or folder of the vault in Obsidian when it's installed (else in whatever Windows uses). */
function openInObsidian(p) {
  let obsidian = '';
  try { obsidian = app.getApplicationNameForProtocol('obsidian://'); } catch { /* treat as missing */ }
  if (obsidian) shell.openExternal(`obsidian://open?path=${encodeURIComponent(p)}`).catch(() => shell.openPath(p));
  else shell.openPath(p);
}
function openToday() {
  const v = vaultDir();
  if (!v) return;
  try { openInObsidian(desk.ensureDaily(v)); } catch { shell.openPath(v); }
}
async function chooseVault() {
  const r = await dialog.showOpenDialog({
    title: 'Pick your Obsidian vault folder', defaultPath: vaultDir() || app.getPath('documents'),
    buttonLabel: 'Use this vault', properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return;
  settings.vault = r.filePaths[0];
  saveSettings();
  refreshMenus();
  send('buddy:captured', { kind: 'note', label: `📚 notes go to ${path.basename(settings.vault)} ✓` });
}
function stopVault() {
  settings.vault = null;
  saveSettings();
  refreshMenus();
}
function httpNote(body) {
  let text = body;
  if (/^\s*\{/.test(body)) { try { text = (JSON.parse(body) || {}).text; } catch { return { ok: false, error: 'bad JSON' }; } }
  text = String(text ?? '').replace(/\r/g, '').trim().slice(0, 4000);
  if (!text) return { ok: false, error: 'send text' };
  let file;
  try { file = addToInbox(text); } catch (e) { return { ok: false, error: `couldn't write the note (${e.code || e.message})` }; }
  send('buddy:captured', { kind: 'note', label: 'noted ✓' });
  return { ok: true, file };
}
function openInbox() {
  try { if (!fs.existsSync(inboxPath())) { fs.mkdirSync(path.dirname(inboxPath()), { recursive: true }); fs.writeFileSync(inboxPath(), '# Buddy Inbox\n\n'); } } catch { /* opening will say */ }
  shell.openPath(inboxPath());
}
async function chooseInbox() {
  const r = await dialog.showSaveDialog({ title: 'Where should quick notes go?', defaultPath: inboxPath(), buttonLabel: 'Use this file', filters: [{ name: 'Markdown', extensions: ['md', 'txt'] }] });
  if (r.canceled || !r.filePath) return;
  settings.inboxFile = r.filePath;
  saveSettings();
  refreshMenus();
}

// ---- quick capture: one box for notes and reminders (capture.html)
let capWin = null;
const CAP_W = 420, CAP_H = 190;
function openCapture(prefill = '') {
  if (capWin && !capWin.isDestroyed()) {
    capWin.show(); capWin.focus();
    capWin.webContents.send('capture:init', { text: prefill });
    return;
  }
  const near = win && !hidden ? win.getBounds() : null;
  const wa = (near ? screen.getDisplayMatching(near) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
  // just above him if he's out; otherwise a third of the way down the screen with your cursor
  let x = near ? near.x + near.width / 2 - CAP_W / 2 : wa.x + (wa.width - CAP_W) / 2;
  let y = near ? near.y + near.height - 96 - CAP_H : wa.y + wa.height * 0.3;
  x = Math.round(Math.min(Math.max(x, wa.x), wa.x + wa.width - CAP_W));
  y = Math.round(Math.min(Math.max(y, wa.y), wa.y + wa.height - CAP_H));
  capWin = new BrowserWindow({
    x, y, width: CAP_W, height: CAP_H,
    frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, show: false,
    title: 'Claude Buddy', // the activity watcher treats it as his own window
    webPreferences: { preload: path.join(__dirname, 'capture-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  capWin.setAlwaysOnTop(true, 'floating');
  capWin.setMenu(null);
  capWin.webContents.on('will-navigate', (e) => e.preventDefault());
  capWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  capWin.loadFile(path.join(ROOT, 'capture.html'));
  capWin.once('ready-to-show', () => {
    if (!capWin) return;
    capWin.show(); capWin.focus();
    capWin.webContents.send('capture:init', { text: prefill });
  });
  capWin.on('closed', () => { capWin = null; });
}
function closeCapture() {
  if (capWin && !capWin.isDestroyed()) capWin.destroy();
  capWin = null;
}
/** What the box would do with this text: { kind: empty | note | reminder | need-time, label }. */
function capturePreview(text) {
  const t = String(text || '').trim();
  if (!t) return { kind: 'empty', label: '' };
  if (desk.isReminder(t)) {
    const r = desk.parseReminder(t);
    return r.error ? { kind: 'need-time', label: `⏰ ${r.error}` } : { kind: 'reminder', label: `⏰ ${r.label} — ${r.what}`, r };
  }
  if (vaultDir()) return { kind: 'note', label: `📝 New note in ${path.basename(vaultDir())}\\Inbox` };
  return { kind: 'note', label: `📝 Adds to ${path.basename(inboxPath())}` };
}

// ---- clipboard history: the last 10 things you copied, in memory only. Anything a password manager marks as
// not-for-history (the flags Windows' own clipboard history honours) is skipped.
// Electron 44+ made the clipboard asynchronous (readText / writeText / has return Promises); everything here awaits,
// which also works with the older synchronous API.
let clipHist = [], clipLast = null;
const rawFormat = (name) => `electron application/osclipboard;format="${name}"`;
const copyText = (t) => Promise.resolve().then(() => clipboard.writeText(t)).catch(() => { /* clipboard busy */ });
async function readClipText() {
  const t = await clipboard.readText();
  return typeof t === 'string' ? t : null;
}
/** Has a password manager (or anything else) asked for this not to be kept in clipboard history? */
async function clipExcluded() {
  try {
    if (typeof clipboard.readBuffer === 'function') { // Electron 43 and older
      if (clipboard.readBuffer('ExcludeClipboardContentFromMonitorProcessing').length) return true;
      const c = clipboard.readBuffer('CanIncludeInClipboardHistory');
      return c.length >= 4 && c.readUInt32LE(0) === 0;
    }
    if (await clipboard.has(rawFormat('ExcludeClipboardContentFromMonitorProcessing'))) return true;
    const can = rawFormat('CanIncludeInClipboardHistory');
    if (!(await clipboard.has(can))) return false;
    for (const item of await clipboard.read()) {
      if (!item.types.includes(can)) continue;
      const bytes = new Uint8Array(await (await item.getType(can)).arrayBuffer());
      return bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0; // a DWORD 0: "don't keep"
    }
  } catch { /* format not available: treat it as ordinary */ }
  return false;
}
let clipBusy = false;
async function clipTick() {
  if (!settings.clipHistory || clipBusy) return;
  clipBusy = true; // one read at a time (each is async now)
  try {
    const t = await readClipText();
    if (t == null || t === clipLast) return;
    clipLast = t;
    if (!t.trim() || t.length > 20000 || (await clipExcluded())) return;
    clipHist = desk.pushHistory(clipHist, t, 10);
    refreshMenus();
  } catch (e) {
    inputLog(`clipboard read failed: ${e && e.message}`);
  } finally {
    clipBusy = false;
  }
}
function clipItems() {
  if (!settings.clipHistory) return [{ label: 'Clipboard history is off (Reactions & reminders → Desk tools)', enabled: false }];
  return [
    ...(clipHist.length ? clipHist.map((t) => ({
      label: desk.menuLabel(t),
      click: () => {
        copyText(t);
        clipLast = t;
        clipHist = desk.pushHistory(clipHist, t, 10);
        send('buddy:captured', { kind: 'copy', label: 'copied ✓' });
        refreshMenus();
      },
    })) : [{ label: '(nothing copied yet)', enabled: false }]),
    { type: 'separator' },
    { label: 'Clear clipboard history', enabled: clipHist.length > 0, click: () => { clipHist = []; refreshMenus(); } },
  ];
}

// ---- files dropped on him
function dropMenu(paths) {
  const one = paths.length === 1, name = one ? path.basename(paths[0]) : `${paths.length} items`;
  const said = (label) => send('buddy:captured', { kind: 'file', label });
  const keep = settings.dropFolder && fs.existsSync(settings.dropFolder) ? settings.dropFolder : null;
  return [
    { label: desk.menuLabel(name, 40), enabled: false },
    { type: 'separator' },
    { label: one ? 'Copy path' : 'Copy paths', click: () => { copyText(paths.join('\r\n')); said(one ? 'path copied ✓' : `${paths.length} paths copied ✓`); } },
    { label: one ? 'Zip it' : 'Zip them', click: () => zipFiles(paths) },
    ...(keep ? [{ label: `Move to ${desk.menuLabel(path.basename(keep) || keep, 30)}`, click: () => moveFiles(paths, keep) }] : []),
    {
      label: 'Move to folder…',
      click: async () => {
        const r = await dialog.showOpenDialog({ title: 'Move to…', defaultPath: keep || path.dirname(paths[0]), properties: ['openDirectory', 'createDirectory'] });
        if (r.canceled || !r.filePaths[0]) return;
        settings.dropFolder = r.filePaths[0];
        saveSettings();
        moveFiles(paths, r.filePaths[0]);
      },
    },
    { label: 'Add to inbox', click: () => { try { addToInbox(vaultDir() ? `Dropped files\n${paths.map((p) => `- ${desk.fileLink(p)}`).join('\n')}` : paths.map(desk.fileLink).join('\n')); said('in the inbox ✓'); } catch { said("couldn't write the inbox ✗"); } } },
    { label: 'Show in folder', click: () => shell.showItemInFolder(paths[0]) },
  ];
}
function moveFiles(paths, dir) {
  try {
    const done = desk.moveInto(paths, dir);
    send('buddy:captured', { kind: 'file', label: `moved ${done.length} ✓` });
  } catch (e) {
    send('buddy:captured', { kind: 'error', label: `couldn't move that (${e.code || 'error'}) ✗` });
  }
}
function zipFiles(paths) {
  if (process.platform !== 'win32') return send('buddy:captured', { kind: 'error', label: 'zipping needs Windows ✗' });
  const dest = desk.zipTarget(paths);
  send('buddy:captured', { kind: 'busy', label: 'zipping… ✓' });
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', desk.ZIP_PS], {
    env: { ...process.env, BUDDY_ZIP: JSON.stringify({ paths, dest }) }, windowsHide: true,
  });
  ps.on('error', () => send('buddy:captured', { kind: 'error', label: "couldn't zip that ✗" }));
  ps.on('close', (code) => send('buddy:captured', code === 0
    ? { kind: 'file', label: `zipped ✓ ${path.basename(dest)}` } : { kind: 'error', label: "couldn't zip that ✗" }));
}

/** A menu at the cursor (hotkeys, dropped files). Windows popups only dismiss properly when their window can take focus. */
function popupAtCursor(template) {
  if (!win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint(), b = win.getBounds();
  win.setFocusable(true);
  win.focus();
  Menu.buildFromTemplate(template).popup({
    window: win, x: p.x - b.x, y: p.y - b.y,
    callback: () => { if (win && !win.isDestroyed()) win.setFocusable(false); },
  });
}

// ---- global hotkeys
const hk = (k) => `CommandOrControl+Alt+${k}`;
const HOTKEYS = { N: () => openCapture(''), R: () => openCapture('remind me '), V: () => popupAtCursor(clipItems()) };
let hotkeyOk = {};
function applyHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyOk = {};
  if (!settings.hotkeys) return;
  for (const [k, fn] of Object.entries(HOTKEYS)) {
    try { hotkeyOk[k] = globalShortcut.register(hk(k), fn); } catch { hotkeyOk[k] = false; } // another app has it
  }
}
/** Shown next to a menu item (not registered by the menu: globalShortcut owns it). */
const hkLabel = (k) => (settings.hotkeys && hotkeyOk[k] ? { accelerator: hk(k), registerAccelerator: false } : {});

function deskMenu() {
  const upcoming = reminders().filter((r) => !firing.has(r.id));
  const nowD = new Date();
  return [
    ...[...firing.values()].map((r) => ({
      label: `⏰ ${desk.menuLabel(r.text, 36)}`,
      submenu: [
        { label: 'Done', click: () => settleReminder(r.id) },
        { type: 'separator' },
        ...[[5, 'Snooze 5 min'], [10, 'Snooze 10 min'], [30, 'Snooze 30 min'], [60, 'Snooze 1 hour']].map(([m, label]) => ({ label, click: () => settleReminder(r.id, m) })),
      ],
    })),
    { label: 'Quick note…', ...hkLabel('N'), click: () => openCapture('') },
    { label: 'Remind me…', ...hkLabel('R'), click: () => openCapture('remind me ') },
    {
      label: upcoming.length ? `Reminders (${upcoming.length})` : 'Reminders',
      submenu: upcoming.length
        ? [
          ...upcoming.slice(0, 15).map((r) => ({
            label: `${desk.whenLabel(new Date(r.at), nowD, true)} — ${desk.menuLabel(r.text, 34)}`,
            submenu: [{ label: 'Delete', click: () => removeReminder(r.id) }],
          })),
          { type: 'separator' },
          { label: 'Delete all', click: () => { settings.reminders = []; saveSettings(); refreshMenus(); } },
        ]
        : [{ label: 'None set: try “remind me in 20 min to…”', enabled: false }],
    },
    { label: 'Clipboard', ...hkLabel('V'), submenu: clipItems() },
    vaultDir()
      ? {
        label: 'Obsidian',
        submenu: [
          { label: "Open today's note", click: openToday },
          { label: 'Open the vault', click: () => openInObsidian(vaultDir()) },
          { label: 'Show Inbox folder', click: () => { const d = path.join(vaultDir(), 'Inbox'); shell.openPath(fs.existsSync(d) ? d : vaultDir()); } },
          { type: 'separator' },
          { label: 'Change vault folder…', click: chooseVault },
          { label: `Stop using the vault (back to ${path.basename(inboxPath())})`, click: stopVault },
          { type: 'separator' },
          { label: desk.menuLabel(vaultDir(), 60), enabled: false },
        ],
      }
      : {
        label: 'Inbox',
        submenu: [
          { label: 'Open inbox', click: openInbox },
          { label: 'Show in folder', click: () => (fs.existsSync(inboxPath()) ? shell.showItemInFolder(inboxPath()) : shell.openPath(path.dirname(inboxPath()))) },
          { label: 'Change inbox file…', click: chooseInbox },
          { label: 'Use an Obsidian vault…', click: chooseVault },
          { type: 'separator' },
          { label: desk.menuLabel(inboxPath(), 60), enabled: false },
        ],
      },
    ...(recentNotes.length
      ? [{
        label: 'Recent notifications',
        submenu: [
          ...recentNotes.slice(0, 10).map((n) => ({
            label: `${timeShort(n.t)}  ${desk.menuLabel(n.title ? `${n.title}: ${n.text}` : n.text, 46)}`,
            toolTip: n.text, click: () => copyText(n.text),
          })),
          { type: 'separator' },
          { label: '(click one to copy it)', enabled: false },
        ],
      }]
      : []),
  ];
}

function deskSettingsMenu() {
  const taken = settings.hotkeys && Object.values(hotkeyOk).some((v) => v === false);
  return {
    label: 'Desk tools',
    submenu: [
      { label: `Hotkeys: Ctrl+Alt+N note, R reminder, V clipboard${taken ? ' (some are in use by another app)' : ''}`, type: 'checkbox', checked: !!settings.hotkeys, click: (i) => setSetting('hotkeys', i.checked) },
      { label: 'Clipboard history (kept in memory only)', type: 'checkbox', checked: !!settings.clipHistory, click: (i) => setSetting('clipHistory', i.checked) },
      { label: 'Windows notifications for reminders and alerts', type: 'checkbox', checked: !!settings.notifyToasts, click: (i) => setSetting('notifyToasts', i.checked) },
    ],
  };
}

/** For timers: a surprise in one tick is logged (BUDDY_DEBUG) and skipped, never an error box. */
const safely = (fn) => () => {
  try { Promise.resolve(fn()).catch((e) => inputLog(`${fn.name} failed: ${e && e.stack}`)); } catch (e) { inputLog(`${fn.name} failed: ${e && e.stack}`); }
};

function startDeskTools() {
  try { applyHotkeys(); } catch (e) { inputLog(`hotkeys failed: ${e && e.stack}`); }
  setInterval(safely(remindTick), 1000);
  setInterval(safely(clipTick), 750);
  readClipText().then((t) => { if (clipLast == null) clipLast = t; }).catch(() => { /* fine */ }); // what's on it at start isn't something you just copied
}

function reactionsMenu() {
  const radio = (key, values) => values.map((m) => ({
    label: m ? `Every ${m} min` : 'Off', type: 'radio', checked: settings[key] === m, click: () => setSetting(key, m),
  }));
  return {
    label: 'Reactions & reminders',
    submenu: [
      { label: "React to what I'm doing", type: 'checkbox', checked: settings.reactToApps, click: (i) => setSetting('reactToApps', i.checked) },
      { label: 'Claude Code alerts', type: 'checkbox', checked: settings.ccAlerts, click: (i) => setSetting('ccAlerts', i.checked) },
      { label: 'Sound when Claude Code needs me', type: 'checkbox', checked: settings.ccSound, enabled: settings.ccAlerts, click: (i) => setSetting('ccSound', i.checked) },
      { type: 'separator' },
      { label: 'Stretch reminder (after steady activity)', submenu: radio('stretchMins', [0, 30, 45, 50, 60, 90]) },
      { label: 'Water reminder', submenu: radio('waterMins', [0, 45, 60, 75, 90, 120]) },
      { type: 'separator' },
      { label: `CA/RE/TKR link${caretaker.connected ? ' (connected)' : ''}`, type: 'checkbox', checked: settings.caretakerLink, click: (i) => setSetting('caretakerLink', i.checked) },
      { label: 'Motion tracker beeps', type: 'checkbox', checked: settings.trackerBeeps, click: (i) => setSetting('trackerBeeps', i.checked) },
      { type: 'separator' },
      deskSettingsMenu(),
    ],
  };
}

// "Hide" never really hides the window: a transparent window that goes through hide() -> show() (especially across
// sleep) can come back with a lost drawing surface and stay blank while he walks around invisibly. Instead the window
// stays up, the page stops drawing him, and every click passes through. (`hidden` is declared with the CA/RE/TKR link.)

function repaint() {
  if (win && !win.isDestroyed()) win.webContents.invalidate();
}

function toggleVisible() {
  if (!win) return;
  hidden = !hidden;
  clickThrough = true;
  cursorInside = false;
  win.setIgnoreMouseEvents(true, hidden ? undefined : { forward: true });
  send('buddy:visible', !hidden);
  if (hugWin && !hugWin.isDestroyed() && hugTimer) hugWin.setOpacity(hidden ? 0 : 1); // the clinger on your cursor too
  if (!hidden) {
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, 'floating'); // re-assert in case something pushed us down while hidden
    repaint();
    // "Show" usually comes from the tray's menu, which runs its own modal loop and hands focus around as it closes;
    // mouse handling set up in the middle of that can come back half-broken (clicks never reach him). So once the
    // menu has gone, rebuild it from scratch: take clicks for a moment, then back to click-through with forwarding.
    setTimeout(() => {
      if (!win || win.isDestroyed() || hidden) return;
      win.setFocusable(false);
      win.setIgnoreMouseEvents(false);
      win.setIgnoreMouseEvents(true, process.env.BUDDY_TEST === 'nohook' ? undefined : { forward: true });
      clickThrough = true;
      cursorInside = false;
      win.setAlwaysOnTop(true, 'floating');
      win.moveTop();
      send('buddy:visible', true); // the page resets its side to match
      repaint();
    }, 250);
  }
  refreshMenus();
}

function menuTemplate() {
  const visible = win && !hidden;
  return [
    ...pomoMenu(),
    { type: 'separator' },
    ...deskMenu(),
    { type: 'separator' },
    { label: 'Say hi', enabled: !!visible, click: () => send('buddy:command', { type: 'wave' }) },
    ...(pageSettings().character === 'wick'
      ? [
        { label: 'Write a note for the fire…', enabled: !!visible, click: openNote },
        { label: 'Get excited!', enabled: !!visible, click: () => send('buddy:command', { type: 'excite' }) },
        {
          label: 'Excitement',
          submenu: [['off', 'Off'], ['rarely', 'Rarely'], ['sometimes', 'Sometimes'], ['often', 'Often']].map(([id, label]) => ({
            label, type: 'radio', checked: pageSettings().excite === id, click: () => setChoice('excite', id),
          })),
        },
      ]
      : []),
    ...(pageSettings().character === 'kami'
      ? [{ label: 'Fold something', enabled: !!visible, click: () => send('buddy:command', { type: 'fold' }) }]
      : []),
    ...(pageSettings().character === 'xeno'
      ? [
        { label: 'Climb the walls', enabled: !!visible && !lifeStage, click: () => send('buddy:command', { type: 'climb' }) },
        { label: 'Lurk on the ceiling', enabled: !!visible && !lifeStage, click: () => send('buddy:command', { type: 'ambush' }) },
        { label: 'Creepy noises', type: 'checkbox', checked: settings.xenoNoises !== false, click: (i) => setSetting('xenoNoises', i.checked) },
        { label: 'Lay an egg now', enabled: !!visible, click: () => send('buddy:command', { type: 'egg' }) },
        ...(lifeStage === 'hug' ? [{ label: 'Pull it off', enabled: !!visible, click: () => send('buddy:command', { type: 'pulloff' }) }] : []),
        ...(lifeStage ? [{ label: 'Skip to grown up', enabled: !!visible, click: () => send('buddy:command', { type: 'adult' }) }] : []),
        { label: 'Start from an egg', type: 'checkbox', checked: !!settings.xenoEgg, click: (i) => setSetting('xenoEgg', i.checked) },
        {
          label: 'Cursor ride',
          submenu: [1, 5, 10].map((m) => ({
            label: `${m} minute${m > 1 ? 's' : ''}`, type: 'radio', checked: pageSettings().hugMinutes === m, click: () => setSetting('hugMinutes', m),
          })),
        },
      ]
      : []),
    sleeping
      ? { label: 'Wake up', enabled: !!visible, click: () => send('buddy:command', { type: 'wake' }) }
      : { label: 'Take a nap', enabled: !!visible, click: () => send('buddy:command', { type: 'nap' }) },
    ...(screen.getAllDisplays().length > 1
      ? [{ label: 'Visit the other screen', enabled: !!visible, click: () => send('buddy:command', { type: 'travel' }) }]
      : []),
    { type: 'separator' },
    {
      label: 'Buddy',
      submenu: [
        ...CHARACTERS.map(([id, label]) => ({
          label, type: 'radio', checked: pageSettings().character === id, click: () => setCharacter(id),
        })),
        { type: 'separator' },
        {
          label: 'Wick in 3D', type: 'checkbox', checked: !!settings.wick3d, enabled: pageSettings().character === 'wick',
          click: (i) => setSetting('wick3d', i.checked),
        },
      ],
    },
    { label: 'Stay put (no wandering)', type: 'checkbox', checked: settings.stayPut, click: (i) => setSetting('stayPut', i.checked) },
    { label: "Nap when I'm away", type: 'checkbox', checked: settings.napWhenAway, click: (i) => setSetting('napWhenAway', i.checked) },
    { label: 'Start with Windows', type: 'checkbox', checked: settings.startAtLogin, click: (i) => setSetting('startAtLogin', i.checked) },
    { label: 'Mute all sounds', type: 'checkbox', checked: settings.muted, click: (i) => setSetting('muted', i.checked) },
    reactionsMenu(),
    { type: 'separator' },
    ...(tray ? [{ label: visible ? 'Hide (click the tray icon to bring him back)' : 'Show', click: toggleVisible }] : []),
    { label: 'Quit', click: () => app.quit() },
  ];
}

function refreshMenus() {
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function popupMenu() {
  if (!win) return;
  // Windows popup menus only dismiss properly when their window can take focus.
  win.setFocusable(true);
  win.focus();
  Menu.buildFromTemplate(menuTemplate()).popup({
    window: win,
    callback: () => {
      if (win && !win.isDestroyed()) win.setFocusable(false);
    },
  });
}

function createTray(dataUrl) {
  if (tray) return;
  try {
    const img = nativeImage.createFromDataURL(dataUrl);
    tray = new Tray(img.resize({ width: 16, height: 16, quality: 'best' }));
    tray.setToolTip('Claude Buddy');
    tray.on('click', toggleVisible);
    refreshMenus();
  } catch {
    tray = null; // without a tray, the right-click menu still has Quit
  }
}

// ------------------------------------------------------------------ the clinger on your cursor
// Xeno's life cycle (buddy.js runs it): when his egg hatches, the clinger leaps onto your pointer and rides it for a
// few minutes. It is drawn in its own small, always-on-top window that we move to the cursor about 120 times a
// second. Every click passes straight through it and nothing about the real cursor changes; it just sits under it.
const HUG_W = 80, HUG_H = 80, HUG_HX = 28, HUG_HY = 24; // window size, and where the pointer's tip goes in it (XenoLife.clinger hx, hy x 2)
const LEAP_MS = 450;
let hugWin = null, hugTimer = null, hugLeap = null, hugShake = false, hugLast = '';
let lifeStage = null; // the page's life-cycle stage (for the menu)

const hugSend = (mode) => hugWin && !hugWin.isDestroyed() && hugWin.webContents.send('hug:mode', mode);

function ensureHugWin() {
  if (hugWin && !hugWin.isDestroyed()) return hugWin;
  hugWin = new BrowserWindow({
    width: HUG_W, height: HUG_H, x: -1000, y: -1000,
    transparent: true, backgroundColor: '#00000000', frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, hasShadow: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false,
    title: 'Claude Buddy', // the activity watcher treats it as his own window
    webPreferences: {
      preload: path.join(__dirname, 'hug-preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
    },
  });
  hugWin.setAlwaysOnTop(true, 'screen-saver'); // above ordinary always-on-top windows, him included
  hugWin.setIgnoreMouseEvents(true);
  hugWin.loadFile(path.join(ROOT, 'hug.html'));
  hugWin.on('closed', () => { hugWin = null; clearInterval(hugTimer); hugTimer = null; });
  return hugWin;
}

/** from: where it leaps from (the egg's mouth, screen DIPs), or null to just be on the pointer (picking up after a restart). */
function hugStart(from) {
  const w = ensureHugWin();
  hugLeap = from ? { x: from.x, y: from.y, t0: Date.now() } : null;
  hugShake = false;
  hugLast = '';
  clearInterval(hugTimer);
  hugTimer = setInterval(hugFollow, 8);
  const go = () => {
    if (!hugTimer || w.isDestroyed()) return;
    hugSend(hugLeap ? 'leap' : 'grip');
    hugFollow();
    w.setOpacity(hidden ? 0 : 1);
    if (!w.isVisible()) w.showInactive();
  };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go();
}

function hugFollow() {
  if (!hugWin || hugWin.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  let x = p.x, y = p.y;
  if (hugLeap) { // an arc from the egg to wherever the pointer is now, easing into the landing
    const u = Math.min(1, (Date.now() - hugLeap.t0) / LEAP_MS), e = u * (2 - u);
    const h = Math.min(220, 60 + Math.hypot(p.x - hugLeap.x, p.y - hugLeap.y) * 0.25);
    x = hugLeap.x + (p.x - hugLeap.x) * e;
    y = hugLeap.y + (p.y - hugLeap.y) * e - Math.sin(Math.PI * u) * h;
    if (u >= 1) { hugLeap = null; hugSend('grip'); }
  }
  if (hugShake) { x += Math.round(Math.random() * 6 - 3); y += Math.round(Math.random() * 6 - 3); }
  const key = `${Math.round(x)},${Math.round(y)}`;
  if (key === hugLast) return;
  hugLast = key;
  // setBounds (not setPosition) so crossing monitors with different scaling can't resize it
  hugWin.setBounds({ x: Math.round(x) - HUG_HX, y: Math.round(y) - HUG_HY, width: HUG_W, height: HUG_H });
}

/** 'convulse': shaking, the larva's coming; 'pop': it bursts out (and the page hears where the pointer was). */
function hugMode(mode) {
  if (!hugWin || hugWin.isDestroyed() || !hugTimer) return;
  if (mode === 'convulse') { hugShake = true; hugSend('convulse'); }
  else if (mode === 'pop') {
    hugShake = false;
    hugSend('pop');
    const p = screen.getCursorScreenPoint();
    send('buddy:hug-ended', { x: p.x, y: p.y });
    clearInterval(hugTimer); // the bits fly where it was
    hugTimer = setTimeout(hugStop, 500);
  }
}

function hugStop() {
  clearInterval(hugTimer);
  clearTimeout(hugTimer);
  hugTimer = null; hugLeap = null; hugShake = false; hugLast = '';
  if (hugWin && !hugWin.isDestroyed()) { hugWin.setOpacity(0); hugSend('off'); }
}

// ------------------------------------------------------------------ a note for the fire
// A sticky note you write and toss into Wick's fire. Its text never leaves the note window: the only messages
// are a bare "tossed" / "never mind", nothing is logged or saved, the window runs in an in-memory session with
// spellcheck off, and it is destroyed as soon as the note is tossed.
let noteWin = null;
const NOTE_W = 260;
const NOTE_H = 330;

function openNote() {
  if (noteWin && !noteWin.isDestroyed()) { noteWin.focus(); return; }
  if (!win || hidden) return;
  const b = win.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  // centred over him, with the bottom of the window just above his flame so the note drops straight in
  const x = Math.round(Math.min(Math.max(b.x + b.width / 2 - NOTE_W / 2, wa.x), wa.x + wa.width - NOTE_W));
  const y = Math.round(Math.max(wa.y, b.y + b.height - 70 - NOTE_H + 6));
  noteWin = new BrowserWindow({
    x, y, width: NOTE_W, height: NOTE_H,
    frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, show: false,
    title: 'Claude Buddy', // so the activity watcher treats it as his own window
    webPreferences: {
      preload: path.join(__dirname, 'note-preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      spellcheck: false,
      partition: 'buddy-note', // no "persist:" prefix = in-memory only, gone when the app quits
    },
  });
  noteWin.setAlwaysOnTop(true, 'floating');
  noteWin.setMenu(null);
  noteWin.loadFile(path.join(ROOT, 'note.html'));
  noteWin.once('ready-to-show', () => { if (noteWin) { noteWin.show(); noteWin.focus(); } });
  noteWin.on('closed', () => { noteWin = null; });
}

function closeNote() {
  if (noteWin && !noteWin.isDestroyed()) noteWin.destroy();
  noteWin = null;
}

function createWindow() {
  const primary = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: primary.x + primary.width - WIN_W,
    y: primary.y + primary.height - WIN_H,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: false, // clicking him never steals focus from what you're typing in
    alwaysOnTop: true,
    show: false,
    title: 'Claude Buddy',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required', // the pomodoro chime
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, process.env.BUDDY_TEST === 'nohook' ? undefined : { forward: true });
  if (process.env.BUDDY_DEBUG) {
    win.webContents.on('input-event', (_e, i) => {
      if (/^mouse(Down|Up|Enter|Leave)$/.test(i.type) || (i.type === 'mouseMove' && Math.random() < 0.05)) inputLog(`${i.type} ${i.x},${i.y}`);
    });
  }
  Menu.setApplicationMenu(null);
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // a file dropped on the window must never replace him
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(ROOT, 'index.html'));
  startCursorWatch();
  win.on('closed', () => {
    win = null;
  });

  // Dev aid: BUDDY_SNAP=<folder> saves a PNG of the window every 700 ms (screen grabbers skip transparent windows).
  // BUDDY_SNAP_MS changes the interval; each snapshot's window bounds go to bounds.log.
  // BUDDY_TEST=travel sends him to the other monitor 3 s after start.
  if (process.env.BUDDY_SNAP) {
    let n = 0;
    const dir = process.env.BUDDY_SNAP;
    const timer = setInterval(async () => {
      if (!win || n >= 40) return clearInterval(timer);
      let img;
      try { img = await win.webContents.capturePage(); } catch { return; }
      const name = `snap${String(n++).padStart(2, '0')}.png`;
      fs.writeFileSync(path.join(dir, name), img.toPNG());
      fs.appendFileSync(path.join(dir, 'bounds.log'), `${name} ${JSON.stringify(win.getBounds())}\n`);
      if (hugWin && !hugWin.isDestroyed() && hugTimer) { // the clinger's window too, while it's out
        try { fs.writeFileSync(path.join(dir, 'hug' + name), (await hugWin.webContents.capturePage()).toPNG()); } catch { /* best effort */ }
        fs.appendFileSync(path.join(dir, 'bounds.log'), `hug${name} ${JSON.stringify(hugWin.getBounds())}\n`);
      }
    }, Number(process.env.BUDDY_SNAP_MS) || 700);
  }
  // BUDDY_TEST=pomo starts a focus session (pair with BUDDY_MINUTE_MS to make it short).
  if (process.env.BUDDY_TEST === 'travel') setTimeout(() => send('buddy:command', { type: 'travel' }), 3000);
  if (process.env.BUDDY_TEST === 'pomo') setTimeout(pomoStart, 3000);
  // BUDDY_TEST=burn drops a (blank) note into Wick's fire at 4 s; BUDDY_TEST=note opens the note window at 3 s.
  if (process.env.BUDDY_TEST === 'burn') setTimeout(() => send('buddy:command', { type: 'burn' }), 4000);
  if (process.env.BUDDY_TEST === 'note') setTimeout(openNote, 3000);
  // BUDDY_TEST=leapnow jumps straight to the other screen from wherever he is at 3.5 s (no walk to the edge).
  if (process.env.BUDDY_TEST === 'leapnow') setTimeout(() => send('buddy:command', { type: 'leapnow' }), 3500);
  // BUDDY_TEST=excite makes Wick get excited (zoom around as a sparkler) at 3.5 s.
  if (process.env.BUDDY_TEST === 'excite') setTimeout(() => send('buddy:command', { type: 'excite' }), 3500);
  // BUDDY_TEST=climb sends Xeno up the walls at 3.5 s; vent / ventother through a vent (this screen / the other) at 3.5 s;
  // hiss makes him hiss at 3.5 s and 7 s.
  if (process.env.BUDDY_TEST === 'climb') setTimeout(() => send('buddy:command', { type: 'climb' }), 3500);
  // BUDDY_TEST=corner: the same, but starting just short of the bottom-left corner and crawling slowly round it
  if (process.env.BUDDY_TEST === 'corner') setTimeout(() => send('buddy:command', { type: 'climb', corner: true }), 3500);
  // BUDDY_TEST=climbvent: up the wall at 3.5 s, then through a vent from up there at 20 s and 34 s
  if (process.env.BUDDY_TEST === 'climbvent') {
    setTimeout(() => send('buddy:command', { type: 'climb' }), 3500);
    [20000, 34000].forEach((ms) => setTimeout(() => send('buddy:command', { type: 'vent', away: 4 }), ms));
  }
  // (a test vent trip keeps him in the ducts 4 s; BUDDY_TEST=ventlong uses his normal, long time away)
  if (process.env.BUDDY_TEST === 'vent') setTimeout(() => send('buddy:command', { type: 'vent', away: 4 }), 3500);
  if (process.env.BUDDY_TEST === 'ventlong') setTimeout(() => send('buddy:command', { type: 'vent' }), 3500);
  if (process.env.BUDDY_TEST === 'ventother') setTimeout(() => send('buddy:command', { type: 'vent', dest: 'other', away: 4 }), 3500);
  // BUDDY_TEST=hide: hides him at 3 s and brings him back at 5 s (as the tray icon / menu would)
  if (process.env.BUDDY_TEST === 'hide') [3000, Number(process.env.BUDDY_HIDE_MS || 5000)].forEach((ms) => setTimeout(toggleVisible, ms));
  // BUDDY_TEST=traymenu: hides him at 3 s, then pops the tray's menu at 5 s (at 1500,700) so "Show" can be picked by hand
  if (process.env.BUDDY_TEST === 'traymenu') {
    setTimeout(toggleVisible, 3000);
    setTimeout(() => tray && tray.popUpContextMenu(undefined, { x: 1500, y: 700 }), 5000);
  }
  // BUDDY_TEST=showlater: brings him back at 25 s if he's been hidden (to test hiding from the menu by hand)
  if (process.env.BUDDY_TEST === 'showlater') setTimeout(() => hidden && toggleVisible(), 25000);
  if (process.env.BUDDY_TEST === 'hiss') [3500, 7000].forEach((ms) => setTimeout(() => send('buddy:command', { type: 'hiss' }), ms));
  // BUDDY_TEST=moves: Xeno stands up at 3.5 s, sprints across the screen at 10 s, then goes down a vent at 17 s
  if (process.env.BUDDY_TEST === 'moves') {
    setTimeout(() => send('buddy:command', { type: 'rise' }), 3500);
    setTimeout(() => send('buddy:command', { type: 'sprint' }), 10000);
    setTimeout(() => send('buddy:command', { type: 'vent', away: 4 }), 17000);
  }
  // BUDDY_TEST=ambush: Xeno scurries up to the ceiling over the cursor at 3.5 s and lurks there (put the cursor under him)
  if (process.env.BUDDY_TEST === 'ambush') setTimeout(() => send('buddy:command', { type: 'ambush' }), 3500);
  // BUDDY_TEST=charge: winds him right up and charges the cursor at 4 s (keep the cursor low on his screen, off to one side)
  if (process.env.BUDDY_TEST === 'charge') {
    setTimeout(() => send('buddy:command', { type: 'agit', value: 0.9 }), 3000);
    setTimeout(() => send('buddy:command', { type: 'charge' }), 4000);
  }
  // BUDDY_TEST=still: dead still for 20 s from 3.5 s (move the cursor around him: his head ticks after it)
  if (process.env.BUDDY_TEST === 'still') setTimeout(() => send('buddy:command', { type: 'still', secs: 20 }), 3500);
  // BUDDY_TEST=edgepeek: peeks in round a free side of his screen at 3.5 s
  if (process.env.BUDDY_TEST === 'edgepeek') setTimeout(() => send('buddy:command', { type: 'edgepeek' }), 3500);
  // BUDDY_TEST=egg lays Xeno's egg at 3 s; lifecycle also hatches it at 6 s without the cursor coming near
  // (pair with BUDDY_HUG_SECS for a short cursor ride and BUDDY_GROW_SECS for quick growth spurts).
  if (process.env.BUDDY_TEST === 'egg' || process.env.BUDDY_TEST === 'lifecycle') setTimeout(() => send('buddy:command', { type: 'egg' }), 3000);
  if (process.env.BUDDY_TEST === 'lifecycle') setTimeout(() => send('buddy:command', { type: 'hatch' }), 6000);
  // BUDDY_TEST=fold has Kami fold something at 4 s and again at 11 s.
  if (process.env.BUDDY_TEST === 'fold') [4000, 11000].forEach((ms) => setTimeout(() => send('buddy:command', { type: 'fold' }), ms));
  // BUDDY_TEST=mail pretends Outlook came to the front 8 s after start.
  if (process.env.BUDDY_TEST === 'mail') setTimeout(() => send('buddy:activity', { kind: 'mail', proc: 'OUTLOOK', inTerminal: false }), 8000);
  // BUDDY_TEST=nudge: stretch nudge at 8 s, a fake "Claude Code needs you" (as if you were in another app) at 24 s,
  // water nudge at 40 s.
  if (process.env.BUDDY_TEST === 'nudge') {
    setTimeout(() => send('buddy:command', { type: 'nudge', kind: 'stretch' }), 8000);
    setTimeout(() => send('buddy:claude-code', { event: 'needs', project: 'test-project', session: 'test', focused: false }), 24000);
    setTimeout(() => send('buddy:command', { type: 'nudge', kind: 'water' }), 40000);
  }
}

function startFeeds() {
  powerMonitor.on('lock-screen', () => { locked = true; });
  // After sleep/unlock the GPU surface can be lost; ask for a fresh frame (twice, the second once the GPU has settled).
  const wakeRepaint = () => { repaint(); setTimeout(repaint, 1500); };
  powerMonitor.on('unlock-screen', () => { locked = false; wakeRepaint(); });
  powerMonitor.on('suspend', () => { locked = true; });
  powerMonitor.on('resume', () => { locked = false; wakeRepaint(); });
  setInterval(() => send('buddy:idle', locked ? 1e6 : powerMonitor.getSystemIdleTime()), 2000);
  setInterval(pomoTick, 1000);

  const pushDisplays = () => {
    send('buddy:displays', displays());
    refreshMenus(); // "Visit the other screen" depends on the monitor count
    repaint();
  };
  screen.on('display-added', pushDisplays);
  screen.on('display-removed', pushDisplays);
  screen.on('display-metrics-changed', pushDisplays);
}

// BUDDY_DEBUG=1 also logs mouse plumbing (click-through toggles, mouse events reaching the page) to input.log
function inputLog(msg) {
  if (!process.env.BUDDY_DEBUG) return;
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'input.log'), `${new Date().toLocaleTimeString()} ${msg}
`); } catch { /* debug only */ }
}

// Click-through normally relies on Electron forwarding mouse moves to the page (setIgnoreMouseEvents forward), which
// on Windows rides a low-level mouse hook. Windows silently drops such hooks if they ever answer too slowly (busy
// machine, lock/sleep), after which the page never hears the cursor arrive and he can't be clicked or dragged until a
// restart. So we also poll the cursor ourselves and tell the page whenever it's over (or just left) the window.
let clickThrough = true;
let cursorInside = false;
let pointerTick = 0;
function startCursorWatch() {
  setInterval(() => {
    if (!win || win.isDestroyed() || hidden) { cursorInside = false; return; }
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (inside || cursorInside) send('buddy:cursor', { x: p.x - b.x, y: p.y - b.y, inside });
    cursorInside = inside;
    if (pageSettings().character === 'xeno' && ++pointerTick % 2 === 0) send('buddy:pointer', { x: p.x, y: p.y }); // 10×/s: he watches it closely
  }, 50);
}

function wireIpc() {
  ipcMain.handle('buddy:get-init', () => ({ displays: displays(), settings: pageSettings(), pos: settings.pos, pomo: pomoState('init'), activity, caretaker }));
  ipcMain.on('buddy:move', (_e, x, y) => {
    // setBounds (not setPosition) so crossing monitors with different scaling can't resize us.
    if (win) win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIN_W, height: WIN_H });
  });
  ipcMain.on('buddy:ready', () => { if (win) win.showInactive(); pageReady = true; });
  ipcMain.on('buddy:log', (_e, m) => inputLog(`page: ${String(m).slice(0, 300)}`)); // BUDDY_DEBUG only
  ipcMain.on('buddy:ignore', (_e, ignore) => {
    if (!win || hidden) return; // while hidden every click passes through
    if (ignore === clickThrough) return;
    clickThrough = ignore;
    inputLog(`ignore=${ignore}`);
    if (ignore) win.setIgnoreMouseEvents(true, process.env.BUDDY_TEST === 'nohook' ? undefined : { forward: true });
    else win.setIgnoreMouseEvents(false);
  });
  ipcMain.on('buddy:save-pos', (_e, pos) => {
    settings.pos = pos;
    saveSettings();
  });
  ipcMain.on('buddy:sleeping', (_e, s) => {
    sleeping = !!s;
    refreshMenus();
  });
  ipcMain.on('buddy:menu', popupMenu);
  // Xeno's life cycle: remember an egg or a cursor ride across restarts (the short stages after it needn't be)
  ipcMain.on('buddy:life', (_e, life) => {
    const stage = life && typeof life.stage === 'string' ? life.stage : null;
    settings.life = stage === 'egg' || stage === 'hug' ? { stage, left: Math.max(0, Math.round(Number(life.left) || 0)) } : null;
    saveSettings();
    if (stage !== lifeStage) { lifeStage = stage; refreshMenus(); }
  });
  ipcMain.on('hug:start', (_e, from) => hugStart(from && Number.isFinite(from.x) && Number.isFinite(from.y) ? from : null));
  ipcMain.on('hug:mode', (_e, mode) => hugMode(String(mode)));
  ipcMain.on('hug:stop', hugStop);
  // the note window: these carry no data, only that it was tossed or put away
  ipcMain.on('note:toss', (e) => {
    if (!noteWin || e.sender !== noteWin.webContents) return;
    closeNote();
    send('buddy:command', { type: 'burn' });
  });
  ipcMain.on('note:cancel', (e) => {
    if (!noteWin || e.sender !== noteWin.webContents) return;
    closeNote();
  });
  ipcMain.on('buddy:pomo-action', (_e, action) => pomoAction(action));
  // desk tools
  ipcMain.handle('capture:parse', (e, text) => {
    if (!capWin || e.sender !== capWin.webContents) return { kind: 'empty', label: '' };
    const { r, ...shown } = capturePreview(text);
    return shown;
  });
  ipcMain.on('capture:save', (e, text) => {
    if (!capWin || e.sender !== capWin.webContents) return;
    const pv = capturePreview(text);
    if (pv.kind === 'empty') return closeCapture();
    if (pv.kind === 'need-time') return capWin.webContents.send('capture:error', pv.label);
    try {
      if (pv.kind === 'reminder') {
        addReminder(pv.r.at, pv.r.what);
        send('buddy:captured', { kind: 'reminder', label: `⏰ ${pv.r.label} ✓` });
      } else {
        addToInbox(String(text).trim());
        send('buddy:captured', { kind: 'note', label: 'noted ✓' });
      }
      closeCapture();
    } catch (err) {
      capWin.webContents.send('capture:error', `Couldn't save: ${err.code || err.message}`);
    }
  });
  ipcMain.on('capture:cancel', (e) => { if (capWin && e.sender === capWin.webContents) closeCapture(); });
  ipcMain.on('buddy:capture', () => openCapture('')); // middle-click on him
  ipcMain.on('buddy:remind-ack', (_e, a) => { if (a && typeof a.id === 'string') settleReminder(a.id); }); // you clicked him
  ipcMain.on('buddy:drop', (_e, paths) => {
    if (!Array.isArray(paths)) return;
    const ok = paths.filter((p) => typeof p === 'string' && p.length < 1024 && path.isAbsolute(p) && fs.existsSync(p)).slice(0, 200);
    if (ok.length) popupAtCursor(dropMenu(ok));
  });
  ipcMain.on('buddy:tray-icon', (_e, dataUrl) => createTray(dataUrl));
  ipcMain.on('buddy:status', (_e, st) => { if (st && typeof st === 'object') buddyStatus = st; });
  ipcMain.on('buddy:scan', (_e, stats) => {
    if (!caretaker.connected) return;
    caretakerEvents.push({ type: 'scan', stats: stats && typeof stats === 'object' ? stats : {} });
    if (caretakerEvents.length > 10) caretakerEvents.shift();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit(); // he's already on your desktop
} else {
  app.setAppUserModelId('ClaudeBuddy');
  app.whenReady().then(() => {
    loadSettings();
    wireIpc();
    createWindow();
    startFeeds();
    startActivityWatcher();
    startClaudeCodeListener();
    startDeskTools();
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('before-quit', () => {
    quitting = true;
    if (watcher) watcher.kill();
  });
  app.on('window-all-closed', () => app.quit());
}
