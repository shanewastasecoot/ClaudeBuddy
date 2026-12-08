/**
 * Tests for electron/desk.cjs (the reminder parser and friends). Run: npm test
 * "Now" is fixed at Monday 7 Dec 2026, 10:41 local time.
 */
'use strict';
const assert = require('assert');
const D = require('../electron/desk.cjs');

const now = new Date(2026, 11, 7, 10, 41, 0);
const fmt = (d) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const reminders = [
  ['remind me at 3 to call the vendor', 'Mon 12/7 15:00', 'call the vendor'],
  ['remind me to call the vendor at 3pm', 'Mon 12/7 15:00', 'call the vendor'],
  ['remind me in 20 min to check the oven', 'Mon 12/7 11:01', 'check the oven'],
  ['remind me to stretch in an hour', 'Mon 12/7 11:41', 'stretch'],
  ['remind me in half an hour about the build', 'Mon 12/7 11:11', 'the build'],
  ['remind me in 1.5 h to leave', 'Mon 12/7 12:11', 'leave'],
  ['remind me in 2 and a half hours to eat', 'Mon 12/7 13:11', 'eat'],
  ['remind me tomorrow at 9 to send the report', 'Tue 12/8 09:00', 'send the report'],
  ['remind me tomorrow at 3 standup notes', 'Tue 12/8 15:00', 'standup notes'],
  ['remind me tomorrow to water plants', 'Tue 12/8 09:00', 'water plants'],
  ['remind me on friday at 4:30pm to submit timesheet', 'Fri 12/11 16:30', 'submit timesheet'],
  ['remind me monday 9am team sync', 'Mon 12/14 09:00', 'team sync'],
  ['remind me next monday to renew cert', 'Mon 12/14 09:00', 'renew cert'],
  ['remind me at noon lunch', 'Mon 12/7 12:00', 'lunch'],
  ['remind me tonight to take out the trash', 'Mon 12/7 20:00', 'take out the trash'],
  ['remind me at 8 tonight call mom', 'Mon 12/7 20:00', 'call mom'],
  ['remind me at 9 to pick up kids', 'Mon 12/7 21:00', 'pick up kids'],
  ['remind me at 11 to join the call', 'Mon 12/7 11:00', 'join the call'],
  ['remind me at 15:30 deploy', 'Mon 12/7 15:30', 'deploy'],
  ['remind me at 9am gym', 'Tue 12/8 09:00', 'gym'],
  ['remind me this afternoon to file expenses', 'Mon 12/7 15:00', 'file expenses'],
  ['⏰ 4pm check backups', 'Mon 12/7 16:00', 'check backups'],
  ['reminder: in 10 minutes tea', 'Mon 12/7 10:51', 'tea'],
  ['remind me @ 2:15 pm dentist', 'Mon 12/7 14:15', 'dentist'],
  ['remind me at midnight backup check', 'Tue 12/8 00:00', 'backup check'],
];
let n = 0;
for (const [input, when, what] of reminders) {
  const r = D.parseReminder(input, now);
  assert.ok(!r.error, `${input}: ${r.error}`);
  assert.strictEqual(`${fmt(r.at)} | ${r.what}`, `${when} | ${what}`, input);
  n++;
}
for (const bad of ['remind me to call bob', 'remind me today at 9am meeting', 'remind me at 25 lol']) {
  assert.ok(D.parseReminder(bad, now).error, `should be an error: ${bad}`);
  n++;
}
assert.ok(D.isReminder('Remind me x') && D.isReminder('⏰ 3pm') && !D.isReminder('buy milk') && !D.isReminder('reminders are dumb'));
assert.deepStrictEqual(D.readNotify('backup done'), { text: 'backup done', level: 'info', title: null, source: null, sound: false, sticky: false, toast: null });
assert.strictEqual(D.readNotify('{"text":"x","level":"ALERT"}').sticky, true);
assert.ok(D.readNotify('{oops').error && D.readNotify('{"level":"warn"}').error);
assert.strictEqual(D.inboxEntry('call vendor\nabout the quote', now), '- [ ] call vendor _(2026-12-07 10:41)_\n  about the quote\n');
assert.deepStrictEqual(D.pushHistory(['b', 'a', 'c'], 'a'), ['a', 'b', 'c']);
assert.strictEqual(D.menuLabel('a & b\nc'), 'a && b ⏎ c');
// the Obsidian vault: a note per file in Inbox, linked from the daily note's "## Buddy" section
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'buddy-vault-'));
  try {
    assert.strictEqual(D.momentFormat(now, 'dddd, MMMM Do YYYY [w]'), 'Monday, December 7th 2026 w');
    assert.strictEqual(D.noteTitle('- [ ] call [[Bob|the vendor]] re: #work quote?'), 'call the vendor re quote');
    assert.strictEqual(D.noteTitle('   \n#only-a-tag'), 'Note');
    assert.deepStrictEqual(D.noteTags('a #work #a/b #123 x#no #work'), ['work', 'a/b']);
    const one = D.vaultNote(vault, 'call the vendor #work\nabout the quote', now);
    assert.strictEqual(path.relative(vault, one), path.join('Inbox', '2026-12-07 1041 call the vendor.md'));
    assert.strictEqual(fs.readFileSync(one, 'utf8'), '---\ncreated: 2026-12-07T10:41\nsource: buddy\ntags:\n  - inbox\n  - work\n---\n\ncall the vendor #work\nabout the quote\n');
    const two = D.vaultNote(vault, 'call the vendor', now); // same minute, same title: a second file, not an overwrite
    assert.ok(two.endsWith('call the vendor (2).md'));
    const daily = path.join(vault, 'Daily', '2026-12-07.md');
    assert.strictEqual(fs.readFileSync(daily, 'utf8'), '## Buddy\n- 10:41 [[2026-12-07 1041 call the vendor]]\n- 10:41 [[2026-12-07 1041 call the vendor (2)]]\n');
    // Obsidian's own daily-note settings win, template included; buddy lines go in their section, not at the end
    fs.mkdirSync(path.join(vault, '.obsidian'));
    fs.mkdirSync(path.join(vault, 'Templates'));
    fs.writeFileSync(path.join(vault, '.obsidian', 'daily-notes.json'), JSON.stringify({ folder: 'Journal/', format: 'YYYY/MMMM/YYYY-MM-DD', template: 'Templates/Day' }));
    fs.writeFileSync(path.join(vault, 'Templates', 'Day.md'), '# {{date:dddd D MMMM}}\n\n## Buddy\n\n## Notes\n');
    D.vaultNote(vault, 'first', now);
    D.appendDaily(vault, '- [x] 10:41 ⏰ stretch', now);
    assert.strictEqual(fs.readFileSync(path.join(vault, 'Journal', '2026', 'December', '2026-12-07.md'), 'utf8'),
      '# Monday 7 December\n\n## Buddy\n- 10:41 [[2026-12-07 1041 first]]\n- [x] 10:41 ⏰ stretch\n\n## Notes\n');
    n += 6;
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
}
console.log(`desk.cjs: ${n} reminder cases and the helpers pass`);
