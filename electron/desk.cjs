/**
 * desk.cjs — the plain logic behind his desk tools, kept free of Electron so it can be tested with plain Node:
 * reading "remind me at 3 to call the vendor", checking what scripts POST to /notify, writing the inbox file (or
 * notes into an Obsidian vault), and the file shuffling behind dropping files on him.
 */
'use strict';
const fs = require('fs');
const path = require('path');

// ------------------------------------------------------------------ reminders: when, from plain words
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_RE = '(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?';
const UNIT = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, d: 86400, day: 86400, days: 86400 };
const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fortyfive: 45, sixty: 60, ninety: 90, half: 0.5 };
const dayIndex = (w) => DAYS.findIndex((d) => d.startsWith(w.toLowerCase().slice(0, 3)));

/** Does this capture look like a reminder (rather than a note)? */
const isReminder = (text) => /^\s*(⏰|remind(er)?\b|rem:)/i.test(text);

/**
 * Read a reminder out of plain words. now: a Date. Returns { at: Date, what, label } or { error } (no time found, or
 * the time's already gone). Understands, anywhere in the text:
 *   in 20 min · in an hour · in half an hour · in 1.5 h · in 2 days
 *   at 3 · at 3pm · 3:30 pm · 15:30 · noon · midnight · tonight · this afternoon / evening
 *   today · tomorrow (tmrw) · monday · on fri · next tuesday   (a day with no time means 9 am)
 * An hour without am/pm means the next time it comes round ("at 3" at 10 am is 3 pm; at 4 pm it's 3 am).
 */
function parseReminder(input, now = new Date()) {
  let t = ` ${String(input).replace(/\s+/g, ' ').trim()} `;
  t = t.replace(/^\s*(⏰|reminder:?|remind me|remind|rem:)\s*/i, ' ');
  let at = null, dayShift = null, weekday = null, hh = null, mm = 0, mer = null, part = null;
  const cut = (re, fn) => { t = t.replace(re, (...m) => { fn(...m); return ' '; }); };

  // relative: in N units (and "in N and a half hours")
  cut(/\b(?:in|after)\s+(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-?five|forty|sixty|ninety|half(?:\s+an?)?)\s*(and\s+a\s+half\s+)?(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\b/i,
    (_m, n, half, u) => {
      const key = String(n).toLowerCase().replace(/\s+an?$/, '');
      let k = /\d/.test(key) ? parseFloat(key) : WORDNUM[key] ?? 1;
      if (half) k += 0.5;
      at = new Date(now.getTime() + k * UNIT[u.toLowerCase()] * 1000);
    });
  if (!at) {
    cut(/\b(tomorrow|tmrw|tmr|tomorow)\b/i, () => { dayShift = 1; });
    cut(/\btoday\b/i, () => { dayShift = 0; });
    cut(new RegExp(`\\b(?:on\\s+|next\\s+|this\\s+)?${DAY_RE}\\b`, 'i'), (m, w) => { weekday = { i: dayIndex(w), next: /^next/i.test(m.trim()) }; });
    cut(/\b(tonight)\b/i, () => { part = 'pm'; if (dayShift == null) dayShift = 0; });
    cut(/\b(?:this\s+)?(morning)\b/i, () => { part = 'am'; });
    cut(/\b(?:this\s+)?(afternoon|evening)\b/i, () => { part = 'pm'; });
    cut(/\b(?:at\s+|@\s*)?(noon|midday)\b/i, () => { hh = 12; mm = 0; mer = 'pm'; });
    cut(/\b(?:at\s+|@\s*)?midnight\b/i, () => { hh = 0; mm = 0; mer = 'am'; });
    if (hh == null) { // 3pm, 3:30 pm, 15:30, at 3, @3
      cut(/(?:\b(?:at|by)\s+|@\s*|\b)(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|am|pm)\b/i, (_m, h, m2, ap) => { hh = +h; mm = +(m2 || 0); mer = ap[0].toLowerCase() === 'a' ? 'am' : 'pm'; });
    }
    if (hh == null) cut(/(?:\b(?:at|by)\s+|@\s*|\b)(\d{1,2}):(\d{2})\b/, (_m, h, m2) => { hh = +h; mm = +m2; if (hh > 12) mer = 'pm'; });
    if (hh == null) cut(/(?:\b(?:at|by)\s+|@\s*)(\d{1,2})\b/i, (_m, h) => { hh = +h; mm = 0; });
    if (hh != null && (hh > 23 || mm > 59)) return { error: "that time doesn't look right" };
    if (hh == null && weekday == null && dayShift == null && !part) return { error: 'when? try "in 20 min", "at 3pm" or "tomorrow 9am"' };

    // the date
    const d = new Date(now);
    if (weekday) {
      let add = (weekday.i - now.getDay() + 7) % 7;
      if (weekday.next && add === 0) add = 7;
      d.setDate(d.getDate() + add);
    } else if (dayShift) d.setDate(d.getDate() + dayShift);
    const dayGiven = weekday != null || dayShift != null;

    // the time
    if (hh == null) { hh = part === 'pm' ? (dayShift === 0 && !weekday ? 20 : 15) : 9; mm = 0; mer = 'set'; } // tonight 8, afternoon 3, else 9 am
    const to24 = (h, ap) => (ap === 'pm' ? (h % 12) + 12 : ap === 'am' ? h % 12 : h);
    if (mer === 'am' || mer === 'pm') d.setHours(to24(hh, mer), mm, 0, 0);
    else if (mer === 'set') d.setHours(hh, mm, 0, 0);
    else if (part) d.setHours(to24(hh, part), mm, 0, 0);
    else if (hh > 12 || hh === 0) d.setHours(hh, mm, 0, 0);
    else if (dayGiven) d.setHours(hh === 12 ? 12 : hh <= 6 ? hh + 12 : hh, mm, 0, 0); // "tomorrow at 3" = 3 pm, "tomorrow at 8" = 8 am
    else { // no day, no am/pm: the next time that hour comes round
      d.setHours(hh % 12, mm, 0, 0);
      while (d <= now) d.setHours(d.getHours() + 12);
    }
    if (!dayGiven && d <= now) d.setDate(d.getDate() + 1); // "at 9am" when it's past 9: tomorrow
    if (weekday && d <= now) d.setDate(d.getDate() + 7);   // "monday 9am" on a Monday afternoon: next week
    if (d <= now) return { error: "that's already gone by" };
    at = d;
  }

  // what's left is the what: drop the joining words left hanging round the cut-outs
  let what = t.replace(/\s+/g, ' ').trim()
    .replace(/^(?:me\s+)?(?:to|about|that|of|for|:|-|,)\s+/i, '')
    .replace(/\s+(?:at|on|by|in|to|for|from|,|-)$/i, '')
    .replace(/\s+(?:at|on|by)\s+(?=to\b)/i, ' ')
    .trim();
  if (/^(?:to|about)$/i.test(what)) what = '';
  return { at, what: what || 'Reminder', label: whenLabel(at, now) };
}

const clock = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
/**
 * "in 20 min (10:58 AM)", "today 3:00 PM", "tomorrow 9:00 AM", "Fri 9:00 AM", "Dec 24, 9:00 AM".
 * absolute: never "in 20 min" (for menus, which would go stale).
 */
function whenLabel(at, now = new Date(), absolute = false) {
  const mins = Math.round((at - now) / 60000);
  if (!absolute && mins < 1) return `in ${Math.max(1, Math.round((at - now) / 1000))} s`;
  if (!absolute && mins < 60) return `in ${mins} min (${clock(at)})`;
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const days = Math.floor((at - day0) / 86400000);
  if (days === 0) return `today ${clock(at)}`;
  if (days === 1) return `tomorrow ${clock(at)}`;
  if (days < 7) return `${at.toLocaleDateString('en-US', { weekday: 'short' })} ${clock(at)}`;
  return `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${clock(at)}`;
}

// ------------------------------------------------------------------ /notify: what scripts may send
const LEVELS = ['info', 'warn', 'alert'];
/** Control characters out, whitespace squeezed, length capped. */
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
/**
 * A POST body (raw text; JSON or plain) → { text, title, level, sound, sticky, toast, source } or { error }.
 * Plain text is the message itself, so `curl -d "backup done" localhost:47823/notify` works.
 */
function readNotify(raw) {
  let d = null;
  const body = String(raw ?? '');
  if (/^\s*\{/.test(body)) { try { d = JSON.parse(body); } catch { return { error: 'bad JSON' }; } }
  else d = { text: body };
  if (!d || typeof d !== 'object') return { error: 'bad request' };
  const text = clean(d.text ?? d.message ?? d.body, 280);
  if (!text) return { error: 'nothing to say: send text' };
  const level = LEVELS.includes(String(d.level).toLowerCase()) ? String(d.level).toLowerCase() : 'info';
  return {
    text, level,
    title: clean(d.title, 60) || null,
    source: clean(d.source, 40) || null,
    sound: d.sound == null ? level === 'alert' : !!d.sound,
    sticky: d.sticky == null ? level === 'alert' : !!d.sticky, // keeps nudging until you click him
    toast: d.toast == null ? null : !!d.toast,                   // a Windows notification too (null: alerts, or long text)
  };
}

/** A simple rate limit: at most `max` calls per `ms`. */
function limiter(max, ms) {
  const hits = [];
  return () => {
    const t = Date.now();
    while (hits.length && t - hits[0] > ms) hits.shift();
    if (hits.length >= max) return false;
    hits.push(t);
    return true;
  };
}

// ------------------------------------------------------------------ the inbox (a markdown file)
const stamp = (d = new Date()) => `${d.toLocaleDateString('en-CA')} ${d.toTimeString().slice(0, 5)}`;
/** One inbox entry: a task line, extra lines indented under it. */
function inboxEntry(text, d = new Date()) {
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const first = (lines.shift() || '').trim();
  const rest = lines.map((l) => `  ${l}`).join('\n');
  return `- [ ] ${first} _(${stamp(d)})_\n${rest ? `${rest}\n` : ''}`;
}
/** Append to the inbox file (made, with a heading, if it isn't there yet). */
function appendInbox(file, text, d = new Date()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fresh = !fs.existsSync(file);
  fs.appendFileSync(file, `${fresh ? '# Buddy Inbox\n\n' : ''}${inboxEntry(text, d)}`, 'utf8');
}
/** A file as a markdown link (for dropping files into the inbox). */
const fileLink = (p) => `[${path.basename(p)}](<file:///${p.replace(/\\/g, '/').replace(/^\/+/, '')}>)`;

// ------------------------------------------------------------------ an Obsidian vault (a second brain)
// With a vault folder set, each quick note becomes its own file in <vault>/Inbox (front matter: created, source,
// tags), and gets a [[link]] under "## Buddy" in that day's daily note. The daily note's folder, name format and
// template come from Obsidian's own Daily notes settings (.obsidian/daily-notes.json) when there are any.
const pad2 = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const hhmm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** A date in the moment.js tokens Obsidian uses for daily notes (YYYY MMMM MMM MM M Do DD D dddd ddd HH mm; [text] kept). */
function momentFormat(d, fmt) {
  return String(fmt).replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|HH|mm/g, (t, lit) => {
    if (lit !== undefined) return lit;
    switch (t) {
      case 'YYYY': return String(d.getFullYear());
      case 'YY': return String(d.getFullYear()).slice(-2);
      case 'MMMM': return MONTHS[d.getMonth()];
      case 'MMM': return MONTHS[d.getMonth()].slice(0, 3);
      case 'MM': return pad2(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'Do': return ordinal(d.getDate());
      case 'DD': return pad2(d.getDate());
      case 'D': return String(d.getDate());
      case 'dddd': return WEEKDAYS[d.getDay()];
      case 'ddd': return WEEKDAYS[d.getDay()].slice(0, 3);
      case 'HH': return pad2(d.getHours());
      default: return pad2(d.getMinutes()); // mm
    }
  });
}
/** The vault's daily-note settings: { folder, format, template } (no Obsidian settings yet: Daily/, YYYY-MM-DD). */
function vaultConfig(vault) {
  let c = null;
  try { c = JSON.parse(fs.readFileSync(path.join(vault, '.obsidian', 'daily-notes.json'), 'utf8')); } catch { /* none */ }
  if (!c || typeof c !== 'object') return { folder: 'Daily', format: 'YYYY-MM-DD', template: '' };
  return { folder: String(c.folder || '').replace(/^[\\/]+|[\\/]+$/g, ''), format: String(c.format || 'YYYY-MM-DD'), template: String(c.template || '') };
}
/** #tags in the text, as Obsidian reads them (letters, digits, _ - /; not all digits). */
function noteTags(text) {
  const out = [];
  for (const m of String(text).matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
    const t = m[1].replace(/\/+$/, '');
    if (t && !/^\d+$/.test(t) && !out.includes(t)) out.push(t);
  }
  return out;
}
/** A file name from the note's first line: links and tags unwrapped, characters Windows or Obsidian dislike dropped. */
function noteTitle(text) {
  const first = String(text).replace(/\r/g, '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  let t = first
    .replace(/^([-*+]\s+(\[.\]\s+)?|#+\s+|>\s*)/, '')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, '$1')
    .replace(/[\\/:*?"<>|#^[\]`]/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (t.length > 60) t = t.slice(0, 60).replace(/\s+\S*$/, '') || t.slice(0, 60);
  return t || 'Note';
}
/** The daily note for d: its path (it may not exist yet). */
function dailyPath(vault, d = new Date()) {
  const c = vaultConfig(vault);
  return path.join(vault, c.folder, `${momentFormat(d, c.format)}.md`);
}
/** Make the daily note if it isn't there, from the vault's daily-note template when it has one. Returns its path. */
function ensureDaily(vault, d = new Date()) {
  const file = dailyPath(vault, d);
  if (fs.existsSync(file)) return file;
  const c = vaultConfig(vault);
  let body = '';
  if (c.template) {
    try {
      const tpl = path.join(vault, /\.md$/i.test(c.template) ? c.template : `${c.template}.md`);
      body = fs.readFileSync(tpl, 'utf8')
        .replace(/\{\{date(?::([^}]*))?\}\}/g, (_m, f) => momentFormat(d, f || c.format))
        .replace(/\{\{time(?::([^}]*))?\}\}/g, (_m, f) => momentFormat(d, f || 'HH:mm'))
        .replace(/\{\{title\}\}/g, momentFormat(d, c.format));
    } catch { /* no template after all */ }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { flag: 'wx' });
  return file;
}
/** Add a line to the "## Buddy" section of d's daily note (the section is made at the end if it isn't there). */
function appendDaily(vault, line, d = new Date()) {
  const file = ensureDaily(vault, d);
  const nl = (s) => (s.includes('\r\n') ? '\r\n' : '\n');
  const src = fs.readFileSync(file, 'utf8');
  const eol = nl(src);
  const lines = src.split(/\r?\n/);
  const at = lines.findIndex((l) => /^##\s+Buddy\s*$/.test(l));
  if (at < 0) {
    const sep = !src.length ? '' : src.endsWith('\n') ? (src.endsWith(`${eol}${eol}`) ? '' : eol) : `${eol}${eol}`;
    fs.appendFileSync(file, `${sep}## Buddy${eol}${line}${eol}`, 'utf8');
    return file;
  }
  let end = lines.findIndex((l, i) => i > at && /^#{1,2}\s/.test(l));
  if (end < 0) end = lines.length;
  while (end > at + 1 && !lines[end - 1].trim()) end--; // after the section's last line, not its trailing blanks
  lines.splice(end, 0, line);
  fs.writeFileSync(file, lines.join(eol), 'utf8');
  return file;
}
/** A quick note as its own file in <vault>/Inbox, linked from today's daily note. Returns the new file's path. */
function vaultNote(vault, text, d = new Date()) {
  const body = String(text).replace(/\r/g, '').trim();
  const dir = path.join(vault, 'Inbox');
  fs.mkdirSync(dir, { recursive: true });
  const file = uniquePath(dir, `${isoDay(d)} ${hhmm(d).replace(':', '')} ${noteTitle(body)}.md`);
  const tags = ['inbox', ...noteTags(body).filter((t) => t !== 'inbox')];
  const front = ['---', `created: ${isoDay(d)}T${hhmm(d)}`, 'source: buddy', 'tags:', ...tags.map((t) => `  - ${t}`), '---', ''];
  fs.writeFileSync(file, `${front.join('\n')}\n${body}\n`, { encoding: 'utf8', flag: 'wx' });
  appendDaily(vault, `- ${hhmm(d)} [[${path.basename(file, '.md')}]]`, d);
  return file;
}

// ------------------------------------------------------------------ dropped files
/** dir/name, or "name (2).ext", "name (3).ext"… if that's taken. */
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}
/** Move files/folders into dir (copy + delete across drives). Returns [{ from, to }]; throws on the first failure. */
function moveInto(paths, dir) {
  const done = [];
  for (const from of paths) {
    if (path.resolve(path.dirname(from)) === path.resolve(dir)) { done.push({ from, to: from }); continue; } // already there
    const to = uniquePath(dir, path.basename(from));
    try { fs.renameSync(from, to); } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      fs.cpSync(from, to, { recursive: true, errorOnExist: true });
      fs.rmSync(from, { recursive: true, force: true });
    }
    done.push({ from, to });
  }
  return done;
}
/** Where a zip of these goes: next to the first, named after it (or "Files.zip" for several). */
function zipTarget(paths) {
  const first = paths[0], dir = path.dirname(first);
  const name = paths.length === 1 ? `${path.basename(first, path.extname(first)) || path.basename(first)}.zip` : 'Files.zip';
  return uniquePath(dir, name);
}
/**
 * The PowerShell that zips: paths come in through an environment variable as JSON, never pasted into the script,
 * so no file name can break out of it.
 */
const ZIP_PS = '$ErrorActionPreference="Stop"; $j = $env:BUDDY_ZIP | ConvertFrom-Json; Compress-Archive -LiteralPath $j.paths -DestinationPath $j.dest -CompressionLevel Optimal';

// ------------------------------------------------------------------ clipboard history
/** One line for a menu: newlines shown as ⏎, squeezed, cut to n characters. */
const menuLabel = (s, n = 48) => {
  const one = String(s).replace(/\r?\n/g, ' ⏎ ').replace(/\s+/g, ' ').trim();
  const cutTo = one.length > n ? `${one.slice(0, n - 1)}…` : one;
  return cutTo.replace(/&/g, '&&'); // Windows menus treat & as a mnemonic marker
};
/** Newest first, no repeats, at most max. */
function pushHistory(list, text, max = 10) {
  const next = [text, ...list.filter((x) => x !== text)];
  return next.slice(0, max);
}

module.exports = {
  isReminder, parseReminder, whenLabel, readNotify, limiter, inboxEntry, appendInbox, fileLink,
  uniquePath, moveInto, zipTarget, ZIP_PS, menuLabel, pushHistory, clean,
  momentFormat, vaultConfig, noteTags, noteTitle, dailyPath, ensureDaily, appendDaily, vaultNote,
};
