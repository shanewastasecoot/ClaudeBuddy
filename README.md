# Claude Buddy

A little pixel-art guy who hangs out on top of your taskbar.

## Run

- Double-click `ClaudeBuddy.cmd`, or `npm start` (first time: `npm install`).
- Optional standalone exe: `npm run package` → `release\ClaudeBuddy-win32-x64\ClaudeBuddy.exe`.

## What he does

- Idles (breathes, blinks), wanders along the taskbar, looks around, sits, stretches/yawns, waves.
- **Click** him to pet him. **Drag** to pick him up; let go to drop him, or fling him.
- **Multiple monitors:** now and then he walks to the edge shared with the next screen, peeks over, glances back,
  crouches and leaps across ("wheee!"), then looks around on arrival. Carrying or tossing him across the seam gets a
  reaction too, plus an arrival comment when he lands. "Visit the other screen" in the menu sends him on demand.
- **Pomodoro:** right-click → Start focus. During focus he sits behind a tiny laptop typing, with a progress bar over his
  head (orange = focus, green = break, grey = paused) and stays put. When focus ends he cheers "break time!" (chime +
  Windows notification); 5-min break, 15-min long break after every 4th focus. When the break ends he waves until you
  click him to start the next focus. Hover him to see the time left; the tray tooltip shows it too. Menu: Pause/Resume,
  Skip, Stop, today's count, and settings for focus/break lengths, chime and notifications.
- **Reacts to what you're doing** (once per switch, with per-app cooldowns): Claude desktop app = Claude spark ✻ over
  his head, a cheer ("hi cousin!") and now and then he "thinks along"; code editor / terminal = types along on his
  laptop; Outlook = sips coffee ("morning! ☕" the first time each day); Slack/Teams chat = waves; YouTube etc. = sits
  and watches. **On a call** (any app but Claude using the mic, or a Teams/Zoom meeting window) he sits silently.
- **Claude Code buddy:** while a session works he types along with the spark; when it finishes and you're in another
  app he cheers "<project>: done!"; a permission prompt makes him hop and wave (plus a chime) until you switch to a
  terminal/editor or click him. If you're already in the terminal he just shows a small "✓" / "!".
- **Stretch & water nudges:** after ~50 min of steady keyboard/mouse activity he stretches with you; every ~75 active
  minutes he holds up a glass of water. Click him when done. Ignored = one more ask 15 min later. Skipped during calls
  and focus sessions; a 5-min break or a pomodoro break resets the stretch clock.
- **CA/RE/TKR (IT-Toolkit console) link — "crew pet":** drop him on the console window for a bio-scan (he
  freezes in a green scan beam while the console types his specimen report); with the console in front, or when he
  stands under its window (`underShip()`; dropping him there starts it at once), he carries
  a motion tracker whose "signals" are unfiled inbox captures (beeps faster while CORE drafts, "CONTACT!" when it
  lands); napping while the console is open happens in a hypersleep pod; `$ buddy patrol|scan|sleep|wake|hi|status`
  from the console prompt gives him orders. See IT-Toolkit's README.
- **Pick your buddy:** right-click → **Buddy** → Claude (the crab) or **Wick** (a little flame guy). Wick does everything
  the crab does, in flame form: his whole outline flickers, he leans into the wind when he walks, roars up tall to cheer,
  bends over and puffs smoke when Claude Code needs you, and burns down small and dim to nap. The choice is saved.
  To visit the other screen he shrinks to a single spark, streaks across trailing embers, and reignites on landing.
  **Wick in 3D** (right-click → Buddy → Wick in 3D) swaps the pixel art for a smooth, lit 3D flame drawn live in
  WebGL, styled like hand-drawn fire (red rim, orange, gold and a pale yellow heart that echo his outline, a curling
  tip, side licks and bits breaking off the top) that flickers, sways and morphs smoothly, eyes that follow your cursor when it's near, poses that blend smoothly
  (stretching tall to cheer, squashing on landing, leaning into a walk, burning low and dim to nap), with embers,
  sparks and smoke rising off him. To cross screens he becomes a lit sparkler: a white-hot point spitting forked rays. Same behaviours, props and note-burning as pixel Wick.
- **Kami** (the paper frog): a chubby origami frog folded from two-tone paper, which refolds into other models instead
  of holding props: a **crane** while thinking along with Claude, a **fortune teller** opening and shutting with paper
  confetti to celebrate, an **envelope** for Outlook, a **paper cup** of water for the water reminder, a **paper plane** to
  fly to the other screen (on its own it launches 220–340 px back from the edge; "Visit the other screen" folds it into a
  plane on the spot and flies from wherever it is; it climbs nose-up, levels off, glides down, skids and refolds),
  a sheet dangling by one corner when you carry it, a crumpled ball when thrown (it unfolds on
  landing) and a flat sheet to nap. Now and then it practises a fold on its own (crane, boat, plane, fortune teller,
  cup); right-click → **Fold something** asks for one. Says "okaeri!" (welcome back) after you've been away: *kaeru*
  means both "frog" and "to return".
- **Xeno** (the alien): a sleek, glossy black biomechanical alien in 16-bit-style detail (long swept-back dome with a
  shine, ribcage, dorsal tubes, segmented tail with a blade, long three-fingered claws), an apex predator, not a
  pet. He **never talks**: no words, just body language and noises; only bubbles that tell you something (a pomodoro
  timer, Claude Code needing you) still show.
  - **Stillness.** Mostly he keeps **dead still**: no breathing, tail frozen, pressed low or up and alert, his head
    **snapping to follow your cursor** in sudden ticks, like an insect, and holding there. Get behind him and he's
    suddenly facing the other way. Worked up, he raises his tail over his back and **aims the blade** at your cursor.
  - **Moves.** Poses **blend** into one another instead of popping: he sinks slowly into a crouch, rises slowly, but
    hissing, pouncing and dropping on you happen in an instant. He **prowls** with his shoulders rolling and his head
    held dead level, and now and then **stops mid-step**, one foot in the air, head snapping round, before going on.
    Now and then he **sprints**, galloping off and skidding into a low crouch. He **stands up** on his hind legs to look
    round. He isn't stuck to the taskbar: he crawls the whole edge of the screen, up the walls and upside down
    across the ceiling, bending smoothly round each corner.
  - **Hunting.** He **stalks your cursor**, creeping after it low, but **only while you're not looking**: move the
    cursor toward him and he stops dead until it settles; leave it sitting still nearby and he may pounce. He
    **ambushes** it: scurries up to the ceiling right above it and **lurks** there, drool stretching off his jaw, until
    it passes underneath, then **drops on it** claws first and hisses. Right-click → **Lurk on the ceiling** sends him
    up now.
  - **Mood.** He has a temper. Hovering over him, poking him, waving the cursor about in his face, picking him up and
    throwing him all **wind him up**; left alone he settles down over a minute or two. Calm, he sits and watches;
    worked up, he breathes faster, lashes his tail, hisses sooner and drools, and in the end he **charges** your cursor,
    pulling up just short of it, jaws open. Petting gets an inner-jaw snap at your finger; keep it up and he hisses.
  - **Vents.** The cover slides off a hole ahead of him, he noses over the edge and crawls down it head-first. Then
    he's **gone**, sometimes for a minute or more, and you **hear him in the ducts**: clanks and scrabbling that wander
    across your speakers toward where he'll come out. A vent cover somewhere **rattles**, dust shaking loose, and he
    climbs out of it (floor, wall or ceiling, on this screen or the other). Or he doesn't use a vent at all and just
    **peeks in round the edge of the screen**, only his head showing, watching; catch him at it and he's gone again.
    Hover on him on a wall and as often as not he slips off down a vent rather than face you.
  - **Noises** (all made live, no sound files): a raspy hiss with a growl under it, dry clicking chitter while he
    hunts, and **breathing** you only hear when your cursor's right on top of him. Right-click → **Creepy noises**
    turns the ambient ones off (the hiss stays; **Mute all sounds** silences everything). Nothing plays during a call
    or a focus session.
  - Right-click → **Climb the walls** sends him up now. You can grab him off a wall.
- **Xeno's life cycle** (optional): right-click → **Lay an egg now**, or tick **Start from an egg** so every launch
  starts as one. A ribbed egg pod sits on the taskbar, breathing, its seams glowing. Bring your cursor near and it
  quivers; hold it there a moment and the petals peel back and a pale six-legged **clinger** leaps onto your pointer.
  It rides your cursor for a few minutes (**Cursor ride**: 1 / 5 / 10 min), clutching the arrow from behind like a hand,
  belly toward you (pale plates, a soft pink middle that heaves as it breathes), fingers hooked round, tail coiled; clicks go straight through it and your real cursor is untouched. **Pull it off** ends the
  ride early. Then it shakes, a **larva** bursts out in a spray of bits and drops to the floor with the dead clinger,
  rears up and screeches, and slithers off. It grows up in two quick molts (each leaving a see-through shed skin
  behind) into the adult Xeno, exactly as he always is. **Skip to grown up** jumps straight there. Quit mid-ride and
  the clinger is back on your cursor when he starts again. Until he's out of the larva stage he can't be grabbed and
  ignores menu tricks; hiding him (tray) hides the clinger too and pauses the ride.
- **Wick gets excited** (Wick only): now and then, at random, he gets so excited he crouches, turns into the sparkler
  and zooms around in loops above where he is, then drops back down and reignites. It might be pure vibes, or what
  you're doing (the Claude app, your editor, a video, Outlook, Claude Code finishing, a finished pomodoro), each with
  its own lines. Never on calls, during focus or while he's asleep. Right-click → **Excitement**: Off / Rarely
  (default) / Sometimes / Often, and **Get excited!** to see it now. `BUDDY_TEST=excite` triggers one at 3.5 s.
- **A note for the fire** (Wick only): right-click → **Write a note for the fire…**, write whatever's bugging you, then
  **Toss it in** (or Ctrl+Enter). The note crumples, drops into Wick, and he flares up with a crackle. Esc / Never mind
  puts it away. Nothing you write is kept: the text never leaves the note window (its only messages are a bare
  "tossed"/"never mind"), it isn't logged or saved, the window uses an in-memory session with spellcheck off, and it's
  destroyed the moment you toss.
- Menu → **Reactions & reminders** toggles all of the above and sets the intervals.
- Menu → **Mute all sounds** silences everything he plays (tracker beeps, Claude Code chime, pomodoro chime and
  its notification sound); the individual sound switches keep their values for when you unmute.
- Naps after 5 minutes (not during a focus session or break) of no keyboard/mouse (or a locked screen) and greets you when you're back.
- **Right-click** him (or the tray icon) for: the desk tools (below), Say hi, Take a nap / Wake up, Visit the other screen, Stay put, Nap when I'm away,
  Start with Windows, Hide, Quit. Clicking the tray icon hides/shows him.

## Desk tools

He's also a small toolbox. Everything below is in his right-click menu (and the tray's).

- **Quick capture** (**Ctrl+Alt+N**, or middle-click him): a little box pops up over him. Type a note and press Enter
  and it's added to your **inbox**, a markdown file (`Documents\Buddy Inbox.md` by default; menu → **Inbox** to open it
  or pick another file) as a `- [ ]` task line with the time. Shift+Enter for a new line, Esc to close.
- **Obsidian (a second brain)**: menu → Inbox → **Use an Obsidian vault…** and pick the vault folder. From then on
  each quick note (and `POST /note`, and *Add to inbox* for dropped files) becomes **its own file** in `<vault>\Inbox`,
  named from its first line (`2026-12-08 1432 call the vendor.md`), with properties `created`, `source: buddy` and
  `tags` (`inbox` plus any `#tags` you typed; `[[links]]` work as usual). Each one also gets a `- 14:32 [[link]]` line
  under **## Buddy** in that day's daily note, and reminders you mark done are ticked off there too
  (`- [x] 15:00 ⏰ call the vendor`). The daily note follows Obsidian's own *Daily notes* settings (folder, date
  format, template); with none it's `Daily\YYYY-MM-DD.md`. The menu becomes **Obsidian**: today's note, the vault,
  the Inbox folder, change vault, or stop using it. If the vault folder goes missing he says so rather than writing
  somewhere else. Notes for Wick's fire are never written anywhere, vault or not.
- **Reminders** (**Ctrl+Alt+R** opens the box with "remind me " already typed): start a capture with "remind me" and
  the line under the box shows exactly when it'll go off before you press Enter. He understands things like
  *remind me in 20 min to check the oven*, *remind me at 3 to call the vendor* ("at 3" means the next 3 o'clock),
  *tomorrow 9am standup notes*, *on friday at 4:30pm submit timesheet*, *next monday renew the cert*, *tonight*,
  *this afternoon*, *noon*, *in half an hour*. When one goes off he **walks out holding up a sign** (Kami folds into
  a letter, Xeno rears up), chimes, shows it in his bubble and pops a Windows notification, then keeps reminding you
  every 45 s for ten minutes until you **click him**. Menu → **⏰ (the reminder)** → Done or Snooze 5/10/30/60 min;
  menu → **Reminders** lists what's coming (delete any). They're saved, so they survive a restart, and any that went
  off while he wasn't running show up as "missed" when he starts.
- **Clipboard history** (**Ctrl+Alt+V**, or menu → **Clipboard**): the last 10 things you copied; pick one to put it
  back on the clipboard. Kept in memory only (never written to disk, gone when he quits), and anything a password
  manager marks as private (the same flags Windows' own clipboard history respects) is skipped. Menu → Clear.
- **Drop files on him**: drag files onto him and he opens up to catch them (Xeno opens his jaws). Let go for a menu:
  **Copy path(s)**, **Zip it** (next to the file), **Move to folder…** (it remembers the last folder as a one-click
  **Move to …**), **Add to inbox** (as links) or **Show in folder**.
- **Messages from anything** — `POST http://127.0.0.1:47823/notify` and he says it:
  ```
  curl -d "backup finished" http://127.0.0.1:47823/notify
  curl -H "Content-Type: application/json" -d "{\"text\":\"disk at 95%\",\"title\":\"NAS\",\"level\":\"alert\"}" http://127.0.0.1:47823/notify
  Invoke-RestMethod -Method Post -Uri http://127.0.0.1:47823/notify -Body 'build passed'
  ```
  JSON fields: `text` (required, up to 280 characters), `title`, `level` (`info` waves; `warn` an urgent hop; `alert`
  also chimes and keeps nudging until you click him), `sound`, `sticky` (keep nudging), `toast` (a Windows
  notification: on by default for alerts, long messages, or while he's hidden), `source`. Plain text works too. One
  message at a time, reminders and alerts first; plain messages wait while he naps. Menu → **Recent notifications**
  shows the last ten (click to copy).
  Also `POST /remind` (`in 10 min check the build`, or `{"text": "standup", "at": "2026-12-08T09:00"}`; replies
  with when) and `POST /note` (adds a line to the inbox).
  Only programs on your own machine can reach it, and requests from web pages (anything sending an `Origin` header)
  are refused, so a website can't make him talk. At most 20 requests per 10 s.
- **On a call** he shows only "⏰" or "!", never the words (your screen might be shared), and says the rest once
  the call's over.
- Menu → **Reactions & reminders → Desk tools**: hotkeys on/off (on some keyboards Ctrl+Alt is AltGr, so turn them off
  if they get in the way of typing), clipboard history on/off, Windows notifications on/off.

## How it's built

| File | Role |
| --- | --- |
| `electron/main.cjs` | Transparent, frameless, always-on-top, non-focusable 160×150 window; settings (`%APPDATA%\claude-buddy\buddy-settings.json`), tray, menus, system idle feed, monitor list |
| `electron/preload.cjs` | `window.buddyDesktop` bridge |
| `buddy.js` | Everything about him: procedural sprite (`buildGrid` — 22×14 grid at 5× scale, flat orange crab: 12×8 body, claw nubs, four legs), state machine (`chooseNext`, `update`, `currentPose`), drag/toss physics, pixel-exact hit-testing |
| `index.html` | Canvas + speech bubble styles |

- The page moves its own window (`desk.move`) so his feet sit on the work-area bottom.
  Clicks pass through the window except over his actual pixels (`setIgnoreMouseEvents` toggled from `mousemove`).
  Main also polls the cursor every 50 ms (`startCursorWatch` → `buddy:cursor`): Windows silently drops the low-level mouse
  hook Electron's forwarding uses if it ever answers slowly, after which `mousemove` never arrives and he can't be
  clicked or dragged. Debug with `BUDDY_DEBUG=1` (click-through toggles + mouse events → `input.log`);
  `BUDDY_TEST=nohook` turns forwarding off to prove the poll alone is enough.
- Characters: `settings.character` (`claude` | `wick` | `kami` | `xeno`, list in `CHARACTERS` in `main.cjs`, menu → Buddy). `buildGrid` hands off
  to `buildWick` for the flame, which shapes a body mask from `FLAME` (five tongues per frame: base x, tip row, width, sway),
  colours it by depth inside the outline, then adds the crab's eyes and props. `currentPose` adds `st` (state) and `fl`
  (flicker frame, every 0.17 s) for him, so every behaviour works for both. Concept art lives in `concepts/`.
- Kami: `buildKami` draws the frog from `KAMI_L` (left half, mirrored onto the shaded side) and has one small function per
  origami model (`plane`, `envelope`, `crumple`, `sheet`, `diamond`, `crane`, `boat`, `teller`, `cup`); the `switch (st)` in
  it picks the model per state. `currentPose` adds `st`, a 0.22 s two-beat `k`, and `form`/`ph` for the `fold` state
  (`startFold`, models listed in `FOLDS`). `BUDDY_TEST=fold` folds something at 4 s and 11 s.
  Kami's screen crossing replaces the leap: `leap()` hands off to `startGlide()` (menu: `flyNow()`), states
  `planefold` → `glide` (path in `b.glide`, pitch from the slope) → `planeland` → `arrived()`.
- Xeno: `xeno.js` builds each frame (64×44 cells at 2×, the top 6 rows headroom for standing) from a skeleton instead
  of drawn frames. `Xeno.layout(pose)` places it: torso and pelvis per mode (`idle`, `prowl`, `gallop`, `crouch`,
  `stand`, `rear`, `rest`, `sleep`, `dangle`), a spine bow (`arch`, rolling as he prowls) and `headDrop` (holds the
  head level against the shoulders' bob), the tail's bezier (`up`, `prowl`, `stream`, `low`, `raised`, `lash`, `stand`,
  `curl`, `tap`, `dangle`, or `aim` with `tailAim`) and each leg's targets (gait phase `ph`; a stance/swing walk, or a
  gallop). `Xeno.grid(pose)` draws it: legs by two-bone IK onto those targets, the dome pitched round the neck with jaw
  states (shut / open / inner jaw), body snapped to whole cells so the teeth don't shimmer. Pass `from` (an earlier
  grid's `.layout`) and `u` and it draws partway from that skeleton to this one, point by point: that's how poses
  blend. Grids also carry `.mouth` and `.neck` (cells). Each stamp records which way it faces, which picks one of nine
  chitin tones, plus a rim light and a dome shine so he reads on dark wallpapers. Walking speed and stride:
  `PROWL_*` / `SPRINT_*` (`b.sprint`); standing: state `rise`; skid-stop: `freeze`. `xenoPose` in `buddy.js` maps
  states to poses; `drawXeno` then eases the head (`b.headP`), starts a blend whenever the body shape (mode / tail)
  changes (`blendTime`: slow into settling poses, ~0.07 s into a hiss, pounce, grab or drop) and draws the sprite from
  a small cache (`xSprite`). He draws on the whole window (`#buddy` becomes 160×150, hit-tested from its pixels) rotated onto his
  surface: `b.surf` = floor | left | right | ceil, `(b.fx, b.fy)` is where his feet touch it, `XANCHOR` puts that point
  at the window's bottom-centre / left-middle / right-middle / top-centre. Climbing goes round the work area's edge as
  one loop (`perim`, `perimAt`, `placeOnPerim`, position `b.s`) in `b.climb` with a quarter-circle at each corner
  (feet radius `XCORNER`, spine radius `XCORNER - SPINE`; `s` counts along the spine, `b.rot` is how far he's
  turned, `b.flat` whether his whole body is on one straight side). While climbing, `xPlace` centres the window on
  him but keeps it on the screen (so it parks in a corner while he goes round), and `drawBent` draws him in 2 px
  strips, each placed at its own point on the loop, so his body bends through the corner; he never stops, clings or
  vents half round one. States `climb` / `cling` / `nextClimbLeg`. Off the floor, `setState` turns anything not in `SURF_OK` into letting go (`dropOff`).
  Vents: `startVent(dest, away)` → `ventin` → `invent` (hidden for `away` s; `xs.clank` panned along the way) →
  `ventArrive` (picks the exit, or `startEdgePeek` → `edgepeek`) → `ventrattle` → `ventout`; `drawXeno` draws him in 2 px strips along a path (`ventPath`)
  that runs flat along the surface and bends smoothly down into the hole (or up out of it), so his body pours over
  the edge; `b.ventDist` is how far along it he is (legs step in time with it), `b.ventShift` how far the window has
  followed him out, and the canvas edge hides whatever's below the surface. Speech is filtered by `XENO_INFO`.
- Xeno's mind: `b.agit` (0..1, `tickMood`, `winding`) weights `chooseNext` (still / stalk / ambush / charge / hiss) and
  speeds his breath and tail (`tickTail`). Stalking and head-tracking use `buddy:pointer` (main sends the cursor 10×/s
  while Xeno is out; `ptrVel` is its speed): `xAim` turns it into a head pitch and tail angle in his own frame
  (`xLocal` / `xScreen` convert, any surface). Watching states (`XTICK`: `still`, `lurk`, `cling`, `freeze`,
  `edgepeek`) move the head in ticks (`b.tickP`, `b.tickNext`); `XTURN` states spin round to face a cursor behind him.
  `stalk` freezes while `ptrVel` says the cursor's coming his way (`b.stalkFrozen`); `startCharge` reuses it with
  `b.pounce`. `startAmbush` → `climb` (`c.ambush`) → `lurk` → `b.ambushDrop` (fall pose, hiss on landing).
  `xHesitate` holds a foot mid-step. Drool, splats and vent dust: `xParts`, `xDrool`, `xDust`, drawn in `xDrip`.
  Noises: `xs` (`hiss`, `chitter`, `breath`, `clank`), ambient ones gated by `xs.ok(true)` and setting `xenoNoises`.
- Xeno test switches: `BUDDY_TEST=climb`, `corner` (slowly round the bottom-left corner), `vent` / `ventother` (4 s in the
  ducts), `ventlong` (his normal time away), `hiss`, `climbvent`, `moves` (stand up, sprint, vent), `ambush` (up to the
  ceiling over the cursor), `charge` (winds him up and charges at 4 s), `still` (20 s of watching), `edgepeek`; with
  `BUDDY_DEBUG=1` his climbs, vents and peeks are logged to `input.log`.
- Xeno's life cycle: `xenolife.js` draws the early stages the same way (lit, stamped shapes shaded to a palette):
  `egg({ open, pulse, quiver, empty })` (three petals mapped back onto the closed pod as they open), `clinger({ mode:
  grip | leap | curl, t, squeeze })` (belly view, gripping the pointer from behind since the real arrow always draws on
  top; its tip at cell `hx, hy` at the head; legs fanned out like fingers from sockets in the belly; flat-lit with a dark outline so it reads on light windows), `larva({ mode: slither | rear |
  coil, ph, mouth })`, and `husk(grid)` for shed skins; the young stages are `Xeno.grid` with `size` / `pale` (the
  adult is unchanged when they're left out). In `buddy.js`, `b.life` = egg | hug | burst | larva | young1 | young2 |
  null; while it's one of the first four, `lifeBusy()` makes `setState` ignore everything but `LIFE_STATES`, menu
  commands are ignored, he isn't hit-testable and `drawXeno` hands off to `drawLife`. States: `egg` (cursor within
  `EGG_NEAR` for `EGG_STIR` s, from `buddy:pointer`) → `hatch` → `eggshell` / `hugging` (counting down `b.hugLeft`) →
  `convulse` → `popwait` → `lfall` → `lscreech` → `lslither` / `lpause` → `molt` → young1 → `molt` → young2 → `molt`
  → grown. The ride is `hugWin` in `main.cjs` (`hug.html` + `hug.js`, `hug-preload.cjs`): a click-through 80×80
  window on the `screen-saver` level, moved to `screen.getCursorScreenPoint()` every 8 ms (`hugFollow`, with a leap
  arc from the egg's mouth); `buddy:life` tells main the stage (an egg or a ride is kept in `settings.life` so a
  restart picks it up; it also words the menu). Test switches: `BUDDY_TEST=egg` (lays one at 3 s), `lifecycle` (also
  hatches it at 6 s); `BUDDY_HUG_SECS` / `BUDDY_GROW_SECS` shorten the ride and the growth spurts.
- 3D Wick: `wick3d.js` (WebGL, no model files) evaluates a signed-distance flame (a round base smooth-blended into
  five tapering tongues, bent by a sway and roughened by rising noise), ray-marches and lights it, and colours it in
  layers by how deep inside the silhouette each point is, with crab-style eyes. Excitement: `maybeExcite` / `excite` (path through random
  points, `curveAt`), state `zoom`, setting `excite`. It draws on `#buddy3d` (110×100, under `#buddy`); `#buddy` still draws
  his props (`buildWick` with `propsOnly`) and the particles. In `buddy.js`: `wick3dTarget` maps each state to the
  shape numbers, `render3d` eases toward them and adds cursor gaze, `particles` runs embers/sparks/smoke/trail in
  screen space; `overBuddy` hit-tests the flame by reading the pixel back (`w3.hit`). Setting `wick3d`.
  `tools/wick3d-preview.html` shows every pose side by side (open it in a browser).
- Note for the fire: `note.html` + `electron/note-preload.cjs` (exposes only `toss()` / `cancel()`, no arguments);
  `openNote` / `closeNote` and the `note:toss` / `note:cancel` handlers in `main.cjs`; page side `startBurn`, state `burn`,
  `crackle()`. `BUDDY_TEST=burn` drops a blank note in at 4 s, `BUDDY_TEST=note` opens the note window at 3 s.
- New behaviour = a case in `chooseNext` (when/how often), `update` (what happens), `currentPose` (how he looks).
- New pose part = extend `buildGrid` (legs / arms / eyes / mouth options).
- Dev aid: set `BUDDY_SNAP=<folder>` before starting and the app saves 40 PNGs of its own window (700 ms apart);
  ordinary screen grabbers don't capture transparent windows. `BUDDY_SNAP_MS` sets the interval and window bounds go to
  `bounds.log`; `BUDDY_TEST=travel` sends him to the other monitor 3 s after start.
- Pomodoro: the timer lives in `main.cjs` (`pomo`, `pomoTick`, `pomoMenu`) so it keeps time while he's hidden; the page gets
  `buddy:pomo` state + an `event` (focus-start / focus-end / break-end / paused / resumed / stopped) and reacts in `onPomo`.
  Test quickly with `BUDDY_TEST=pomo BUDDY_MINUTE_MS=1000` (a "minute" becomes 1 s). Note this counts toward today's total.
- Monitor hopping: `neighbours()` (monitors sharing a vertical edge), `startTrip` → `walk` → `peek` → `leap` (ballistic arc that
  clears the higher of the two taskbars) → `land` → `arrived()`.
- Activity: `electron/activity.ps1` runs hidden (Windows PowerShell, via `-EncodedCommand`) and prints the foreground
  process/title and current mic user as JSON lines; `classify()` in `main.cjs` turns that into a kind
  (claude|code|mail|chat|video|browse|meeting|other) sent as `buddy:activity`. Titles never reach the page. App lists
  are `APPS` / `TERMINALS`. Page side: `onActivity`, `react()`, `tickReactions()`.
- Claude Code: `main.cjs` listens on `127.0.0.1:47823` (`POST /claude-code`). Hooks in `~/.claude/settings.json`
  (UserPromptSubmit, Stop, Notification, SessionEnd; async) run
  `curl -s -m 2 -X POST --data-binary @- http://127.0.0.1:47823/claude-code >/dev/null 2>&1 || true`.
  Page side: `onClaudeCode`. Test by piping a fake hook JSON into that curl.
- CA/RE/TKR link: same server, `POST /caretaker/sync` (console → {rect in physical px, inbox, core, core_done};
  reply = {buddy status, events}) and `POST /caretaker/command` ({cmd}). Main converts the rect with
  `screen.screenToDipRect`, pushes `buddy:caretaker` to the page, queues `buddy:scan` events, caches `buddy:status`.
  Page side: `onCaretaker`, `startScan`, `startPatrol`, states `track` / `patrol` / `scan`, pose parts `tracker`,
  `pod`. Fake a console with a script that POSTs those two endpoints.
- Nudges: `activeSec` / `waterSec` counted in `onIdle`; `startNudge`, `nudgeDone`, `nudgeIgnored`.
- Desk tools: the plain logic is `electron/desk.cjs` (no Electron, testable with Node): `parseReminder` / `whenLabel`,
  `readNotify` (what `/notify` accepts), `limiter`, `appendInbox` / `inboxEntry` / `fileLink`, `moveInto` /
  `uniquePath` / `zipTarget` / `ZIP_PS` (zipping runs `Compress-Archive` with the paths passed as JSON in an environment
  variable, never pasted into the script), `menuLabel`, `pushHistory`. `main.cjs` "desk tools" section: `/notify`,
  `/remind`, `/note` (`httpNotify` / `httpRemind` / `httpNote`, `fromBrowser`, `httpLimit`), reminders in
  `settings.reminders` (`addReminder`, `remindTick` every second once the page is ready, `firing` for the ones going
  off, marked `fired` until settled, `settleReminder` for Done / snooze), `toast`, the inbox (`inboxPath`,
  `openInbox`, `chooseInbox`), quick capture (`openCapture`, `capturePreview`, `capture.html` +
  `capture-preload.cjs`: parse / save / cancel only), clipboard history (`clipTick` every 750 ms, `clipExcluded`,
  `clipItems`), dropped files (`dropMenu`, `moveFiles`, `zipFiles`, `popupAtCursor`), hotkeys (`applyHotkeys`, setting
  `hotkeys`), menus (`deskMenu`, `deskSettingsMenu`). The main window refuses navigation, so a stray drop can't replace
  him. Page side (`buddy.js` "desk tools"): `alertQ` / `queueAlert` / `tickAlerts` / `showAlert` / `alertUp`
  (sticky) / `alertDone` (clicking him), `onCaptured` (the "noted ✓" feedback), state `remind` (pose part `sign`;
  Kami's `envelope`), file catching (`dragover` / `drop` → `desk.dropFiles`, which gets real paths with
  `webUtils.getPathForFile` in the preload; state `catch`), `say(…, force)` lets these through Xeno's silence.
  `BUDDY_TEST=nudge` = stretch at 8 s, fake Claude Code alert at 24 s, water at 40 s.
- Hide/Show never calls `win.hide()`: a transparent window that's been hidden (especially overnight/through sleep) can
  come back blank while he keeps walking invisibly. Instead `toggleVisible` sends `buddy:visible`, the page hides its
  body and freezes, and the window goes fully click-through. `repaint()` (`webContents.invalidate`) also runs after
  resume/unlock and monitor changes.
- Start Electron via `ClaudeBuddy.cmd` / `npm start`, not `electron .` — VS Code shells set `ELECTRON_RUN_AS_NODE`.
