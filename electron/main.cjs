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
const { app, BrowserWindow, Tray, Menu, Notification, powerMonitor, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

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

function startClaudeCodeListener() {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST') return reply(res, 404);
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
  ipcMain.on('buddy:ready', () => win && win.showInactive());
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
  });
  app.on('before-quit', () => {
    quitting = true;
    if (watcher) watcher.kill();
  });
  app.on('window-all-closed', () => app.quit());
}
