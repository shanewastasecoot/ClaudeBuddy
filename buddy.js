/**
 * buddy.js — the little guy: procedural pixel-art sprite, behaviour state machine,
 * physics for being picked up and dropped, and mouse hit-testing.
 *
 * Coordinates: b.fx / b.fy are his FEET in screen DIPs (fy = the ground he stands on,
 * normally the top of the taskbar). The window is moved so its bottom-centre sits there.
 *
 * Behaviours while you work: idle (breathing, blinking), walk, look around, sit,
 * stretch/yawn, wave. Naps when the computer has been idle for a few minutes and
 * wakes up when you come back. Click = pet, drag = pick up, release = drop or toss.
 */
'use strict';
(() => {
  const desk = window.buddyDesktop || null;

  // ---------------------------------------------------------------- tuning
  const GW = 22, GH = 14, SCALE = 5;          // sprite grid and pixel size
  const WIN_W = 160, WIN_H = 150;              // keep in sync with electron/main.cjs
  const WALK_SPEED = 32;                       // px per second
  const GRAVITY = 2200;                        // px per second²
  const SLEEP_AFTER = 300;                     // seconds of no keyboard/mouse before napping
  const REACH = 58;                            // farthest any pose sticks out sideways from his feet (waving claw)
  const EDGE = REACH + 2;                      // keep this far from screen edges so no part of him spills onto the next monitor

  const PAL = {
    body: '#d97757',
    eye: '#1b1311',
    lid: '#cbc5bb',     // the back of his little laptop's lid
    lidEdge: '#9b948a',
    lidMark: '#f3efe8',
    mug: '#4f86c6',      // coffee mug (Outlook) — coloured so it shows on light and dark wallpapers
    coffee: '#6e3320',
    glass: '#5fb4e6',    // water glass (hydration nudge)
    glassTop: '#bfe4f7',
    trkCase: '#3a3f37',  // motion tracker (CA/RE/TKR)
    trkScreen: '#0c3a1c',
    trkSweep: '#46ff86',
    trkBlip: '#e2ffe9',
    pod: '#8a9aa6',      // hypersleep pod
    frost: '#d8f0fa',
    podOn: '#46ff86',
    podOff: '#1f5a35',
    steam: '#cfc8c0',
    sign: '#fffaf0',     // the reminder sign he holds up
    signInk: '#6e3320',
    signEdge: '#cbc5bb',
  };

  // ---------------------------------------------------------------- sprite
  /**
   * Build one frame as a GW×GH grid of colours (null = transparent). Flat orange, no outline:
   * a 12×8 block body, tall 1×2 eyes, 2×2 claw nubs on the sides and four 1-px legs.
   * p: { legs: stand|walkA|walkB|sit|dangle, arms: down|wave1|wave2|up|type1|type2|rest|none,
   *      eyes: open|blink|happy|closed|wide|down, mouth: null|o, face: -1|0|1, bob: 0|1, squash: -1..2,
   *      laptop: true (sitting behind it during a focus session), spark: 0|1|2 (Claude spark over his head, two
   *      twinkle frames), cup: null|mug|glass (held in his right claw), arms also: chin (thinking) }
   */
  function buildGrid(p) {
    if (settings.character === 'wick') return buildWick(p);
    if (settings.character === 'kami') return buildKami(p);
    const g = Array.from({ length: GH }, () => new Array(GW).fill(null));
    const set = (x, y, c) => { if (x >= 0 && x < GW && y >= 0 && y < GH) g[y][x] = c; };
    const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };

    const squash = p.squash || 0;
    const bodyW = 12 + squash * 2;
    const bodyH = 8 - squash;
    const legH = p.legs === 'sit' ? 0 : p.legs === 'dangle' ? 3 : p.bob ? 1 : 2;
    const bottom = GH - 1 - legH;
    const top = bottom - bodyH + 1;
    const x0 = Math.round(11.5 - bodyW / 2);
    const x1 = x0 + bodyW - 1;
    const f = p.face || 0;

    // body
    rect(x0, top, bodyW, bodyH, PAL.body);

    // four legs; walking lifts alternate pairs
    if (legH) {
      [x0 + 1, x0 + 3, x1 - 3, x1 - 1].forEach((x, i) => {
        let h = legH;
        if (p.legs === 'walkA' && i % 2 === 0) h = 1;
        if (p.legs === 'walkB' && i % 2 === 1) h = 1;
        rect(x, bottom + 1, 1, h, PAL.body);
      });
    }

    // claws
    const ay = top + 4;
    const claw = (x, y, w = 2, h = 2) => rect(x, y, w, h, PAL.body);
    switch (p.arms) {
      case 'down': claw(x0 - 2, ay); claw(x1 + 1, ay); break;
      case 'wave1': claw(x0 - 2, ay); claw(x1 + 1, top - 3, 2, 3); break;
      case 'wave2': claw(x0 - 2, ay); claw(x1 + 1, top + 1); claw(x1 + 3, top - 1); break;
      case 'up': claw(x0 - 2, top - 3, 2, 3); claw(x1 + 1, top - 3, 2, 3); break;
      case 'type1': claw(x0 - 2, ay); claw(x1 + 1, ay + 1); break; // tapping away
      case 'type2': claw(x0 - 2, ay + 1); claw(x1 + 1, ay); break;
      case 'rest': claw(x0 - 2, ay + 1); claw(x1 + 1, ay + 1); break;
      case 'chin': claw(x0 - 2, ay); claw(x1 + 1, ay - 2); break; // hmm...
      default: break; // 'none' — tucked in
    }

    // eyes
    const ey = top + 2;
    for (const ex of [x0 + 2 + f, x1 - 2 + f]) {
      switch (p.eyes) {
        case 'blink': set(ex, ey + 1, PAL.eye); break;
        case 'closed': rect(ex - 1, ey + 1, 3, 1, PAL.eye); break;
        case 'happy': set(ex - 1, ey + 1, PAL.eye); set(ex, ey, PAL.eye); set(ex + 1, ey + 1, PAL.eye); break;
        case 'wide': rect(ex, ey - 1, 1, 3, PAL.eye); break;
        case 'down': rect(ex, ey + 1, 1, 2, PAL.eye); break; // looking at his screen
        case 'up': rect(ex, ey - 1, 1, 2, PAL.eye); break;   // thinking
        default: rect(ex, ey, 1, 2, PAL.eye);
      }
    }
    if (p.mouth === 'o') rect(11 + f, top + 5, 2, 1, PAL.eye);

    // laptop: lid seen from behind, covering his lower half
    if (p.laptop) {
      rect(x0 + 1, bottom - 2, bodyW - 2, 3, PAL.lid);
      rect(x0 + 1, bottom - 2, bodyW - 2, 1, PAL.lidEdge);
      rect(11, bottom - 1, 2, 1, PAL.lidMark);
    }

    // a cup resting on his right claw (lifted a pixel mid-sip)
    if (p.cup === 'mug') {
      const cx = x1 + 1, cy = ay - 3 - (p.sipping ? 1 : 0);
      rect(cx, cy, 3, 3, PAL.mug);           // mug
      rect(cx, cy, 3, 1, PAL.coffee);        // coffee at the rim
      set(cx + 3, cy + 1, PAL.mug);          // handle
      if (p.steam) set(cx + (p.steam === 1 ? 0 : 2), cy - 2, PAL.steam); // a wisp of steam
    } else if (p.cup === 'glass') {
      const cx = x1 + 1, cy = ay - 4 - (p.sipping ? 1 : 0);
      rect(cx, cy, 2, 4, PAL.glass);
      rect(cx, cy, 2, 1, PAL.glassTop);
    }

    // a reminder: a little sign held up over his head in both claws, scribbled on
    if (p.sign) {
      const sy = top - 4;
      rect(x0, sy, bodyW, 3, PAL.sign);
      rect(x0, sy + 2, bodyW, 1, PAL.signEdge);
      for (let x = x0 + 2; x <= x1 - 2; x++) if ((x + (p.sign === 2 ? 1 : 0)) % 3) set(x, sy + 1, PAL.signInk);
    }

    // motion tracker held in front of him: case + antenna, a screen with a sweeping line and (signals) a blip
    if (p.tracker) {
      const tx = 9, ty = bottom - 3;
      rect(tx, ty, 5, 4, PAL.trkCase);
      set(tx + 4, ty - 1, PAL.trkCase);
      rect(tx + 1, ty + 1, 3, 2, PAL.trkScreen);
      set(tx + p.tracker, ty + 2, PAL.trkSweep);
      set(tx + p.tracker, ty + 1, PAL.trkSweep);
      if (p.blip) set(tx + 2, ty + 1, PAL.trkBlip);
    }

    // hypersleep pod: metal frame around him, frosted glass, a blinking status light; 'open' = lid lifting
    if (p.pod) {
      const lid = p.pod === 'open' ? 1 : 3;
      rect(5, lid, 14, 1, PAL.pod);                        // lid
      rect(4, lid + 1, 1, GH - lid - 1, PAL.pod);          // sides
      rect(19, lid + 1, 1, GH - lid - 1, PAL.pod);
      if (p.pod === 'open') { set(3, 1, PAL.steam); set(20, 2, PAL.steam); set(2, 3, PAL.steam); } // the hiss
      else {
        set(5, 4, PAL.frost); set(6, 4, PAL.frost); set(5, 5, PAL.frost);  // frost in the corners
        set(18, 4, PAL.frost); set(17, 4, PAL.frost); set(18, 5, PAL.frost);
        set(16, 7, PAL.frost); set(15, 8, PAL.frost);                     // glint on the glass
      }
      set(11, lid, p.podLight ? PAL.podOn : PAL.podOff);
      set(12, lid, p.podLight ? PAL.podOn : PAL.podOff);
    }

    // the Claude spark, twinkling between a "+" and an "x"
    if (p.spark) {
      const sx = 11, sy = top - 3;
      set(sx, sy, PAL.body);
      if (p.spark === 1) { set(sx, sy - 1, PAL.body); set(sx, sy + 1, PAL.body); set(sx - 1, sy, PAL.body); set(sx + 1, sy, PAL.body); }
      else { set(sx - 1, sy - 1, PAL.body); set(sx + 1, sy - 1, PAL.body); set(sx - 1, sy + 1, PAL.body); set(sx + 1, sy + 1, PAL.body); }
    }
    return g;
  }

  // ---------------------------------------------------------------- Wick, the flame
  // His whole body is one flame: a rounded base rising in a dome into five tongues (a tall curling middle one,
  // two mid, two low licks up the sides). Each flicker frame leans the tongues differently, so the outline
  // itself moves. Colour is layered by depth inside the outline: deep-red tips, red rim, orange, a yellow
  // heart that licks up the tongues, and a white-hot spot low down. Same 1×2 dark eyes as the crab.
  const FP = { R: '#e2552b', T: '#b9321c', F: '#ff8a2a', Y: '#ffc444', y: '#fff0b0', E: '#3a1a0e', S: '#ffd36b', K: '#7a7a80', r: '#a8401f' };
  // tongues: [base x, tip row, half-width at the base, sway at the tip]
  const FLAME = {
    a:      [[10.5, 1, 3.2, 1.6], [8.2, 4, 1.4, -1.4], [13.0, 3, 1.4, 1.8], [6.2, 8, 1.0, -1.2], [15.0, 7, 1.0, 1.0]],
    b:      [[10.5, 0, 3.2, -1.4], [8.0, 3, 1.4, -1.8], [13.2, 5, 1.4, 1.0], [6.0, 7, 1.0, -0.8], [15.2, 8, 1.0, 1.4]],
    c:      [[10.5, 2, 3.2, 0.8], [7.8, 5, 1.4, -0.6], [13.4, 2, 1.4, 2.0], [6.4, 7, 1.0, -1.6], [14.8, 8, 1.0, 0.6]],
    lean:   [[10.5, 1, 3.0, -2.6], [8.0, 4, 1.4, -2.2], [13.0, 3, 1.4, -1.2], [6.2, 8, 1.0, -1.6], [15.0, 7, 1.0, -0.6]], // trailing left = moving right
    lean2:  [[10.5, 2, 3.0, -2.0], [8.2, 3, 1.4, -2.6], [13.2, 4, 1.4, -0.8], [6.0, 7, 1.0, -1.2], [15.2, 8, 1.0, -1.0]],
    tall:   [[10.5, 0, 3.0, 1.8], [7.6, 0, 1.8, -2.3], [13.6, 1, 1.8, 2.5], [5.6, 3, 1.2, -2.5], [15.6, 3, 1.2, 2.5]],
    bent:   [[10.5, 2, 2.4, 4.5], [8.2, 4, 1.4, 3.0], [13.2, 3, 1.4, 4.5], [6.6, 7, 1.0, 1.5], [15.0, 6, 1.0, 3.5]],
    squash: [[10.5, 5, 3.0, 1.0], [7.4, 6, 1.6, -1.2], [13.6, 6, 1.6, 1.2], [5.6, 8, 1.1, -1.0], [15.6, 8, 1.1, 1.0]],
    small:  [[10.5, 6, 2.0, 1.0], [8.8, 8, 1.0, -0.8], [12.4, 7, 1.0, 1.0]],
  };
  // bits of flame breaking off above the tips, and the sides wavering out a pixel
  const FLAME_BITS = {
    a: [[12, 0, 'F'], [6, 3, 'R']], b: [[8, 0, 'R'], [15, 2, 'F']], c: [[10, 0, 'F'], [5, 2, 'R'], [16, 4, 'R']],
    lean: [[13, 1, 'R'], [16, 3, 'F']], lean2: [[15, 2, 'R'], [12, 0, 'F']],
    tall: [[9, 0, 'R'], [4, 1, 'F'], [17, 0, 'R']], squash: [[10, 3, 'F']], small: [[11, 4, 'R']],
  };
  const FLAME_WAVER = { a: [[4, 10], [17, 9]], b: [[4, 9], [17, 11]], c: [[4, 11], [17, 10]], lean: [[17, 10]], lean2: [[17, 9]] };
  const FLAME_SPARKS = {
    a: [[3, 3], [18, 2], [5, 0], [17, 5], [2, 7]], b: [[4, 1], [19, 4], [2, 5], [16, 0]], c: [[3, 6], [18, 0], [6, 1], [19, 6]],
  };
  const FLAME_SMOKE = [[17, 0], [18, 1], [19, 0], [16, 1]];
  const FLAME_ASH = { a: [[7, 0], [14, 1]], b: [[13, 0], [8, 2]], c: [[6, 1], [15, 0], [11, 0]] };
  const NOTE = { paper: '#fbe77a', fold: '#d9be45', ink: '#8a7a3a' };
  const FLICKER = ['a', 'b', 'c', 'b', 'a', 'c'];

  function buildWick(p) {
    const g = Array.from({ length: GH }, () => new Array(GW).fill(null));
    const set = (x, y, c) => { if (x >= 0 && x < GW && y >= 0 && y < GH) g[y][x] = c; };
    const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };

    // which flame shape this pose calls for
    const st = p.st || 'idle', fl = p.fl || 'a';
    let frame = fl, small = false, dim = false, flip = false, sparks = null, smoke = null, ash = null;
    let eyes = p.eyes || 'open';

    // crossing to another screen: he shrinks to a single spark and streaks across, trailing embers
    if (st === 'leap') {
      if (p.propsOnly) return g;
      const cx = 10, cy = 9, back = -(p.vx || 1), tail = p.vy < 0 ? 1 : -1;
      rect(cx - 1, cy - 1, 4, 4, FP.Y);
      rect(cx, cy, 2, 2, FP.y);
      [[cx - 1, cy - 1], [cx + 2, cy - 1], [cx - 1, cy + 2], [cx + 2, cy + 2]].forEach(([x, y]) => set(x, y, FP.F));
      const trail = [FP.F, FP.F, FP.R, FP.R, FP.T, FP.T, FP.T];
      const skip = fl === 'b' ? 1 : 0; // the trail twinkles as he flies
      trail.forEach((c, i) => {
        if ((i + skip) % 3 === 2) return;
        const k = i + 2;
        set(Math.round(cx + 0.5 + back * (k + 1)), Math.round(cy + 0.5 + tail * k * 0.45), c);
      });
      return g;
    }

    switch (st) {
      case 'walk': case 'patrol': frame = p.legs === 'walkA' ? 'lean' : 'lean2'; flip = (p.face || 0) < 0; break;
      case 'sleep': small = true; dim = true; frame = 'small'; flip = fl === 'b'; eyes = 'closed'; break;
      case 'waking': small = true; frame = 'small'; break;
      case 'stretch': case 'nudgeStretch': if (p.arms === 'up') frame = 'tall'; break;
      case 'wave': frame = p.arms === 'wave1' ? 'squash' : fl; break;
      case 'pet': case 'cheer': frame = 'tall'; sparks = FLAME_SPARKS[fl]; break;
      case 'held': case 'fall': case 'scan': frame = 'tall'; break;
      case 'land': // reigniting after a landing: a small flame that pops back up with a scatter of sparks
        if (p.squash >= 2) { small = true; frame = 'small'; } else { frame = 'squash'; sparks = FLAME_SPARKS[fl]; }
        break;
      case 'peek': if (p.squash) { small = true; frame = 'small'; } break; // gathering himself before the jump
      case 'burn': // a note dropping into him, then a big flare
        if (p.noteY == null) { frame = 'tall'; sparks = FLAME_SPARKS[fl]; ash = FLAME_ASH[fl]; }
        break;
      case 'alert': frame = 'bent'; smoke = FLAME_SMOKE; break;
      default: break;
    }
    const mx = (x) => (flip ? 21 - x : x);

    if (!p.propsOnly) { // the pixel flame and face (3D Wick renders its own and only borrows the props below)
    // body mask: rounded base + a dome + the tongues
    const base = small ? { cy: 11.8, rx: 4.0, ry: 2.0 } : frame === 'squash' ? { cy: 11.4, rx: 6.6, ry: 2.5 } : { cy: 10.8, rx: 5.8, ry: 3.0 };
    const on = Array.from({ length: GH }, () => new Array(GW).fill(false));
    const fill = (x, y) => { if (x >= 0 && x < GW && y >= 0 && y < GH) on[y][x] = true; };
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const dx = (x - 10.5) / base.rx, dy = (y - base.cy) / base.ry;
      if (dx * dx + dy * dy <= 1 || (y === 13 && Math.abs(x - 10.5) <= base.rx * 0.75)) fill(x, y);
    }
    (FLAME_WAVER[frame] || []).forEach(([x, y]) => fill(mx(x), y));
    const tongues = FLAME[frame].map(([x0, tip, w0, sway]) => [flip ? 21 - x0 : x0, tip, w0, flip ? -sway : sway]);
    const y0 = Math.round(base.cy);
    {
      const top = Math.min(...tongues.map((t) => t[1])) + (small ? 1 : 2), lean = tongues[0][3] * 0.35;
      for (let y = y0; y >= top; y--) {
        const t = (y0 - y) / Math.max(1, y0 - top), hw = base.rx * 0.92 * Math.sqrt(1 - t * t), cx = 10.5 + lean * t * t;
        for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) fill(x, y);
      }
    }
    const streak = new Set();
    tongues.forEach(([x0, tip, w0, sway], i) => {
      for (let y = y0; y >= tip; y--) {
        const t = (y0 - y) / Math.max(1, y0 - tip), hw = w0 * Math.pow(1 - t, 0.9), cx = x0 + sway * t * t;
        const xa = Math.round(cx - hw), xb = Math.round(cx + hw);
        if (xb < xa) fill(Math.round(cx), y); else for (let x = xa; x <= xb; x++) fill(x, y);
        if (i < 3 && t < 0.6) streak.add(y * GW + Math.round(cx));
      }
    });

    // colour by depth inside the outline
    const inside = (x, y) => y >= GH || (y >= 0 && x >= 0 && x < GW && on[y][x]);
    const depth = (x, y) => {
      let d = 0;
      for (let r = 1; r <= 3; r++) {
        if (![[r, 0], [-r, 0], [0, r], [0, -r]].every(([a, c]) => inside(x + a, y + c))) break;
        d = r;
      }
      return d;
    };
    const cool = { [FP.y]: FP.Y, [FP.Y]: FP.F, [FP.F]: FP.R, [FP.R]: FP.r, [FP.T]: FP.r };
    const tone = (c) => (dim ? cool[c] || c : c);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      if (!on[y][x]) continue;
      const d = depth(x, y);
      let c = d === 0 ? FP.R : d === 1 ? FP.F : FP.Y;
      if (d >= 1 && streak.has(y * GW + x)) c = FP.Y;   // yellow licking up the tongues
      if (d === 0 && y < base.cy - 4) c = FP.T;         // tips cool to a deeper red
      if (d >= 3 && y >= base.cy) c = FP.y;             // white-hot heart down low
      set(x, y, tone(c));
    }
    (FLAME_BITS[frame] || []).forEach(([x, y, k]) => { if (!on[y][mx(x)]) set(mx(x), y, tone(FP[k])); });

    // face: the crab's eyes, shifted by where he's looking
    const f = p.face || 0;
    let ey = small ? 11 : frame === 'squash' ? 11 : 10;
    if (p.laptop) ey = 9;
    if (p.tracker) ey = 7;
    for (const ex of [small ? 9 + f : 8 + f, small ? 12 + f : 13 + f]) {
      switch (eyes) {
        case 'blink': set(ex, ey + 1, FP.E); break;
        case 'closed': rect(ex - 1, ey + 1, 2, 1, FP.E); break;
        case 'happy': set(ex - 1, ey + 1, FP.E); set(ex, ey, FP.E); set(ex + 1, ey + 1, FP.E); break;
        case 'wide': rect(ex, ey - 1, 1, 3, FP.E); break;
        case 'down': rect(ex, ey + 1, 1, 2, FP.E); break;
        case 'up': rect(ex, ey - 1, 1, 2, FP.E); break;
        default: rect(ex, ey, 1, 2, FP.E);
      }
    }
    if (p.mouth === 'o') rect(10 + f, small ? 13 : 12, 2, 1, FP.E);
    (sparks || []).forEach(([x, y]) => { if (!g[y][x]) set(x, y, FP.S); });
    (smoke || []).forEach(([x, y]) => set(mx(x), y, FP.K));
    (ash || []).forEach(([x, y]) => { if (!g[y][x]) set(x, y, FP.K); }); // flecks of the note floating up
    }
    if (p.noteY != null) { // the crumpled sticky note on its way in
      const ny = p.noteY;
      rect(10, ny, 3, 3, NOTE.paper);
      set(10, ny, NOTE.fold); set(12, ny + 2, NOTE.fold); set(11, ny + 1, NOTE.ink);
    }

    // props, same as the crab's
    if (p.laptop) {
      rect(7, 11, 10, 3, PAL.lid);
      rect(7, 11, 10, 1, PAL.lidEdge);
      rect(11, 12, 2, 1, PAL.lidMark);
    }
    if (p.cup === 'mug') {
      const cx = 17, cy = 8 - (p.sipping ? 1 : 0);
      rect(cx, cy, 3, 3, PAL.mug);
      rect(cx, cy, 3, 1, PAL.coffee);
      set(cx + 3, cy + 1, PAL.mug);
      if (p.steam) set(cx + (p.steam === 1 ? 0 : 2), cy - 2, PAL.steam);
    } else if (p.cup === 'glass') {
      const cx = 17, cy = 7 - (p.sipping ? 1 : 0);
      rect(cx, cy, 2, 4, PAL.glass);
      rect(cx, cy, 2, 1, PAL.glassTop);
    }
    if (p.sign) { // the reminder sign, held up beside him
      rect(15, 3, 6, 4, PAL.sign);
      rect(15, 6, 6, 1, PAL.signEdge);
      for (let x = 16; x <= 19; x++) if ((x + (p.sign === 2 ? 1 : 0)) % 3) { set(x, 4, PAL.signInk); set(x, 5, (x % 2) ? PAL.signInk : PAL.sign); }
      rect(16, 7, 1, 3, PAL.signEdge); // its stick
    }
    if (p.tracker) {
      const tx = 9, ty = 10;
      rect(tx, ty, 5, 4, PAL.trkCase);
      set(tx + 4, ty - 1, PAL.trkCase);
      rect(tx + 1, ty + 1, 3, 2, PAL.trkScreen);
      set(tx + p.tracker, ty + 2, PAL.trkSweep);
      set(tx + p.tracker, ty + 1, PAL.trkSweep);
      if (p.blip) set(tx + 2, ty + 1, PAL.trkBlip);
    }
    if (p.pod) {
      const lid = p.pod === 'open' ? 1 : 3;
      rect(5, lid, 14, 1, PAL.pod);
      rect(4, lid + 1, 1, GH - lid - 1, PAL.pod);
      rect(19, lid + 1, 1, GH - lid - 1, PAL.pod);
      if (p.pod === 'open') { set(3, 1, PAL.steam); set(20, 2, PAL.steam); set(2, 3, PAL.steam); }
      else { set(5, 4, PAL.frost); set(6, 4, PAL.frost); set(5, 5, PAL.frost); set(18, 4, PAL.frost); set(17, 4, PAL.frost); set(18, 5, PAL.frost); }
      set(11, lid, p.podLight ? PAL.podOn : PAL.podOff);
      set(12, lid, p.podLight ? PAL.podOn : PAL.podOff);
    }
    // the Claude spark floats beside him (his tip is where the crab's would go)
    if (p.spark) {
      const sx = 18, sy = 2, o = '#d97757';
      set(sx, sy, o);
      if (p.spark === 1) { set(sx, sy - 1, o); set(sx, sy + 1, o); set(sx - 1, sy, o); set(sx + 1, sy, o); }
      else { set(sx - 1, sy - 1, o); set(sx + 1, sy - 1, o); set(sx - 1, sy + 1, o); set(sx + 1, sy + 1, o); }
    }
    return g;
  }

  // ---------------------------------------------------------------- Kami, the paper frog
  // A chubby frog folded from two-tone kami: green outside, white inside. A crease down the middle splits a lit left
  // half from a shaded right half, the big eyes sit in folded triangle nubs, a white flap folds down as a bib and the
  // toes are folded points. Instead of holding props, Kami refolds into a different origami model for many states.
  const KP = { H: '#7fd0a1', G: '#45a477', D: '#2b6f50', W: '#f4f0e6', w: '#d9d1c1', E: '#1d2333', R: '#f2a3a0', O: '#d97757', B: '#5fb4e6', b: '#bfe4f7' };
  const KAMI_MIRROR = { H: 'G', G: 'D', D: 'D', W: 'w', w: 'w', E: 'E', R: 'R' }; // right half = shaded side of the crease
  const KAMI_L = { // left half of the frog, columns 0-10; mirrored onto 11-21
    2: '......H....', 3: '.....WWH...', 4: '....HWEHH..', 5: '...HHWEHHHH', 6: '..HHHHHHHHH', 7: '..HHHHHHHHH',
    8: '..HRRHHHHHE', 9: '..HHHHHHHWW', 10: '...HHHHHHHW', 11: '..WDDDDDDDD', 12: '.WHH...HH..', 13: 'WHH....H...',
  };
  const CONFETTI = [
    [[3, 2, '#f2a3a0'], [18, 1, '#7fb2e6'], [5, 7, '#fbe77a'], [17, 6, '#b9a3f2'], [1, 10, '#7fb2e6'], [20, 9, '#f2a3a0']],
    [[2, 4, '#fbe77a'], [19, 3, '#b9a3f2'], [4, 9, '#f2a3a0'], [18, 10, '#fbe77a'], [6, 1, '#7fb2e6'], [15, 0, '#f2a3a0']],
  ];
  const FOLDS = { crane: 'a crane', boat: 'a boat', plane: 'a paper plane', teller: 'a fortune teller', cup: 'a cup' };

  function buildKami(p) {
    const g = Array.from({ length: GH }, () => new Array(GW).fill(null));
    const set = (x, y, c) => { if (x >= 0 && x < GW && y >= 0 && y < GH) g[y][x] = c; };
    const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };
    const span = (y, xa, xb, fn) => { for (let x = xa; x <= xb; x++) set(x, y, fn(x)); };
    const row = (y, x, s) => [...s].forEach((ch, i) => { if (ch !== '.') set(x + i, y, KP[ch]); });
    const split = (x) => (x < 10.5 ? KP.H : KP.G); // lit left of the centre crease, shaded right
    const st = p.st || 'idle', k = p.k || 0;

    function frog(o = {}) {
      const l = o.lift || 0;
      const put = (x, y, ch, lift = l) => { if (ch === '.') return; set(x, y - lift, KP[ch]); set(21 - x, y - lift, KP[KAMI_MIRROR[ch]]); };
      for (const [y, r] of Object.entries(KAMI_L)) { if (o.hop && +y >= 12) continue; [...r].forEach((ch, x) => put(x, +y, ch)); }
      // eyes sit in the folded nubs: clear them, then draw the look
      [[5, 3], [6, 3], [5, 4], [6, 4], [5, 5], [6, 5]].forEach(([x, y]) => put(x, y, 'H'));
      const f = o.face || 0, e = o.eyes || 'open';
      if (e === 'blink' || e === 'closed') { rect(5, 5 - l, 2, 1, KP.E); rect(15, 5 - l, 2, 1, KP.E); }
      else if (e === 'happy') [[5, 5], [6, 4], [7, 5], [16, 5], [15, 4], [14, 5]].forEach(([x, y]) => set(x, y - l, KP.E));
      else {
        rect(5, 3 - l, 2, 3, KP.W);
        rect(15, 3 - l, 2, 3, KP.w);
        const pl = f < 0 ? 5 : 6, pr = f > 0 ? 16 : 15;
        (e === 'down' ? [5] : e === 'up' ? [3, 4] : e === 'wide' ? [4] : [4, 5]).forEach((y) => { set(pl, y - l, KP.E); set(pr, y - l, KP.E); });
      }
      if (o.mouth === 'o') rect(10, 8 - l, 2, 2, KP.E);
      if (o.hop) [[3, 10, 'H'], [2, 11, 'H'], [2, 12, 'H'], [1, 13, 'W'], [8, 10, 'H'], [8, 11, 'H'], [8, 12, 'W']].forEach(([x, y, c]) => put(x, y, c, 0));
      if (o.wave === 1) { set(1, 6, KP.H); set(1, 7, KP.H); set(0, 5, KP.W); }   // a front leg up
      if (o.wave === 2) { set(1, 8, KP.H); set(0, 9, KP.W); }                    // and down
    }
    /** Paper plane facing dir; pitch -1 = nose up (climbing), 1 = nose down (descending). */
    function plane(dir, pitch = 0) {
      const X = (x) => (dir < 0 ? 21 - x : x);
      // tilt by shifting each column up or down around the middle of the plane
      const Y = (x, y) => y + Math.round((X(x) - 10.5) * 0.22 * dir * pitch);
      const r = (y, x, s) => [...s].forEach((ch, i) => { if (ch !== '.') set(X(x + i), Y(x + i, y), KP[ch]); });
      r(4, 2, 'H'); r(5, 2, 'HHH'); r(6, 3, 'HHHHHH'); r(7, 4, 'HHHHHHHHHHH');
      r(8, 5, 'WWWWWGGGGGGGGGGG'); r(9, 7, 'DDDDDDDDDDD'); r(10, 9, 'DDDDD');
      set(X(17), Y(17, 8), KP.E);
    }
    function envelope(blink) {
      row(5, 4, 'GGGGGGGGGGGGGG'); row(6, 4, 'WGGGGGGGGGGGGW'); row(7, 4, 'WWGGGGGGGGGGWW');
      row(8, 4, blink ? 'WWWGGGGGGGGWWW' : 'WWWGGEGGEGGWWW');
      row(9, 4, 'WWWWGGGGGGWWWW'); row(10, 4, 'WWWWWDGGDWWWWW'); row(11, 4, 'WWWWWWDDWWWWWW');
      row(12, 4, 'wwwwwwwwwwwwww'); set(5, 13, KP.G); set(16, 13, KP.G);
    }
    /** A crumpled paper ball. rot (0-3) turns its facets so it tumbles as it falls; flat = squashed on impact. */
    function crumple(rot = 0, flat = false) {
      const cols = [KP.H, KP.W, KP.G, KP.D, KP.H];
      const cy = flat ? 11.6 : 9.6, rx = flat ? 6.0 : 4.6, ry = flat ? 2.2 : 4.0;
      for (let y = 4; y < 14; y++) for (let x = 3; x < 19; x++) {
        const dx = x - 10.5, dy = y - cy;
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;
        const a = Math.atan2(dy, dx) + rot * (Math.PI / 2);
        const edge = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 0.62;   // darker rim so it reads as a round ball
        const c = cols[Math.floor((((a + 4 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * 5 + ((x * 7 + y * 3) % 5 === 0 ? 0.5 : 0)) % 5];
        set(x, y, edge && c === KP.H ? KP.G : edge && c === KP.W ? KP.w : c);
      }
      if (flat) { rect(8, 11, 2, 1, KP.E); rect(12, 11, 2, 1, KP.E); } // squeezed shut on impact
    }
    function sheet(closed) { // unfolded flat on the ground
      row(11, 6, 'HHHHHDGGGGGG');
      row(12, 5, closed ? 'HRHEEHGEEGRG' : 'HRHHEHGEGGRG');
      row(13, 4, 'DDDDDDDDDDDD');
    }
    function diamond(face) { // the square sheet held up by one corner
      for (let y = 1; y <= 12; y++) for (let x = 4; x <= 17; x++) {
        const dx = Math.abs(x - 10.5), dy = Math.abs(y - 6.5);
        if (dx + dy > 6) continue;
        set(x, y, !face && dx === dy ? KP.D : split(x)); // creases show on the bare sheet
      }
      if (face) { rect(8, 6, 1, 2, KP.E); rect(13, 6, 1, 2, KP.E); rect(10, 9, 2, 1, KP.E); }
    }
    function crane() {
      // wings: one tall point, creased down the middle
      for (let y = 1; y <= 8; y++) { const hw = Math.round((y - 1) * 0.65); span(y, 10 - hw, 10 + hw, (x) => (x < 10 ? KP.H : x === 10 ? KP.D : KP.G)); }
      // body: a small diamond underneath, shaded on the far side
      [[9, 6, 15], [10, 7, 14], [11, 8, 13], [12, 9, 12], [13, 10, 11]].forEach(([y, a, z]) => span(y, a, z, (x) => (x < 10.5 ? KP.G : KP.D)));
      // neck up to the right, head bent forward; tail up to the left (both two pixels thick)
      [[15, 10], [16, 9], [16, 8], [17, 7], [17, 6], [18, 5], [19, 4]].forEach(([x, y]) => { set(x, y, KP.H); set(x + 1, y, KP.G); });
      set(19, 3, KP.H); set(20, 3, KP.E); set(21, 4, KP.D);
      [[6, 10], [5, 9], [5, 8], [4, 7], [4, 6], [3, 5], [2, 4]].forEach(([x, y]) => { set(x, y, KP.H); set(x - 1, y, KP.G); });
      set(1, 3, KP.H); set(2, 3, KP.G);
    }
    function boat() {
      for (let y = 4; y <= 9; y++) { const hw = y - 3.5; span(y, Math.ceil(10.5 - hw), Math.floor(10.5 + hw), split); }
      span(10, 2, 19, () => KP.H); span(11, 3, 18, () => KP.G); span(12, 5, 16, () => KP.G); span(13, 7, 14, () => KP.D);
      set(7, 11, KP.E); set(14, 11, KP.E); set(10, 12, KP.E); set(11, 12, KP.E);
    }
    function teller(open) { // fortune teller: four pockets that pinch open and shut
      const sx = open ? 1 : 1.6;
      for (let y = 3; y <= 13; y++) for (let x = 3; x <= 18; x++) {
        const dx = (x - 10.5) * sx, dy = y - 8.2;
        if (Math.abs(dx) + Math.abs(dy) > 5.6) continue;
        set(x, y, Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? KP.H : KP.D) : (dx < 0 ? KP.W : KP.w));
      }
      set(9, 6, KP.E); set(12, 6, KP.E);
    }
    function cup(closed) { // the traditional paper cup, full of water
      span(5, 7, 14, (x) => (x < 9 || x > 12 ? KP.b : KP.B));
      span(6, 6, 15, () => KP.W);
      [[7, 6, 15], [8, 6, 15], [9, 7, 14], [10, 7, 14], [11, 8, 13], [12, 8, 13], [13, 9, 12]].forEach(([y, a, z]) => span(y, a, z, split));
      [[6, 7], [7, 7], [14, 7], [15, 7], [6, 8], [15, 8]].forEach(([x, y]) => set(x, y, KP.W)); // folded-down flaps
      if (closed) { set(9, 10, KP.E); set(12, 10, KP.E); } else { rect(9, 9, 1, 2, KP.E); rect(12, 9, 1, 2, KP.E); }
      set(8, 11, KP.R); set(13, 11, KP.R);
    }
    const form = (name, dir) => ({ crane, boat, plane: () => plane(dir || 1), teller: () => teller(k === 1), cup: () => cup(false) }[name] || crane)();

    const fo = { eyes: p.eyes, face: p.face, mouth: p.mouth };
    let isFrog = true, props = true;
    switch (st) {
      case 'leap': plane(p.vx || 1); isFrog = false; props = false; break;
      case 'glide': plane(p.vx || 1, p.pitch || 0); isFrog = false; props = false; break;
      case 'planefold': case 'planeland':
        isFrog = p.ph === 'frog'; props = false;
        if (p.ph === 'fold') diamond(false); else if (p.ph === 'plane') plane(p.vx || 1); else frog({ eyes: 'happy' });
        break;
      case 'held': case 'scan': diamond(true); isFrog = false; props = false; break;
      case 'fall': crumple(p.rot || 0); isFrog = false; props = false; break;
      case 'land': // squash on impact, unfold flat, then the frog rises up out of the sheet
        props = false;
        if (p.squash >= 4) { crumple(0, true); isFrog = false; }
        else if (p.squash === 3) { sheet(false); isFrog = false; }
        else if (p.squash === 2) { sheet(false); frog({ lift: -5, eyes: 'open' }); }
        else if (p.squash === 1) frog({ lift: -2, eyes: 'open' });
        else frog({ eyes: 'happy' });
        break;
      case 'sleep': sheet(true); isFrog = false; break;
      case 'think': crane(); isFrog = false; break;
      case 'sip': if (p.cup === 'glass') cup(p.sipping); else envelope(p.sipping); isFrog = false; break;
      case 'remind': if (p.legs === 'walkA' || p.legs === 'walkB') frog({ ...fo, hop: k === 1, lift: k === 1 ? 2 : 0 }); else { envelope(k === 1); isFrog = false; } break; // folds into a letter for you
      case 'catch': frog({ eyes: 'wide', mouth: 'o' }); break;
      case 'cheer':
        teller(k === 1); isFrog = false;
        CONFETTI[k].forEach(([x, y, c]) => { if (!g[y][x]) set(x, y, c); });
        break;
      case 'fold':
        isFrog = false;
        if (p.ph === 'fold') diamond(false); else form(p.form, p.vx);
        break;
      case 'walk': case 'patrol': frog({ ...fo, hop: k === 1, lift: k === 1 ? 2 : 0 }); break;
      case 'stretch': case 'nudgeStretch': frog(p.arms === 'up' ? { hop: true, lift: 2, eyes: 'happy' } : fo); break;
      case 'wave': frog({ ...fo, eyes: 'happy', wave: p.arms === 'wave1' ? 1 : 2 }); break;
      case 'alert': frog({ eyes: 'wide', mouth: k ? 'o' : null, wave: k ? 1 : 2 }); break;
      case 'pet': frog({ ...fo, eyes: 'happy' }); break;
      case 'waking': frog({ eyes: 'wide' }); break;
      default: frog(fo);
    }

    // props (Kami folds into the cup and envelope instead of holding a mug or glass)
    if (props && p.laptop) { rect(7, 11, 10, 3, PAL.lid); rect(7, 11, 10, 1, PAL.lidEdge); rect(11, 12, 2, 1, PAL.lidMark); }
    if (props && p.tracker) {
      const tx = 9, ty = 9;
      rect(tx, ty, 5, 4, PAL.trkCase); set(tx + 4, ty - 1, PAL.trkCase); rect(tx + 1, ty + 1, 3, 2, PAL.trkScreen);
      set(tx + p.tracker, ty + 2, PAL.trkSweep); set(tx + p.tracker, ty + 1, PAL.trkSweep);
      if (p.blip) set(tx + 2, ty + 1, PAL.trkBlip);
    }
    if (p.pod) {
      const lid = p.pod === 'open' ? 1 : 3;
      rect(5, lid, 14, 1, PAL.pod); rect(4, lid + 1, 1, GH - lid - 1, PAL.pod); rect(19, lid + 1, 1, GH - lid - 1, PAL.pod);
      if (p.pod === 'open') { set(3, 1, PAL.steam); set(20, 2, PAL.steam); set(2, 3, PAL.steam); }
      else { set(5, 4, PAL.frost); set(6, 4, PAL.frost); set(5, 5, PAL.frost); set(18, 4, PAL.frost); set(17, 4, PAL.frost); set(18, 5, PAL.frost); }
      set(11, lid, p.podLight ? PAL.podOn : PAL.podOff); set(12, lid, p.podLight ? PAL.podOn : PAL.podOff);
    }
    // the Claude spark, folded from orange paper: between the eye nubs on the frog, beside any other model
    if (p.spark) {
      const sx = isFrog ? 10 : 16, sy = 1, o = KP.O;
      set(sx, sy, o);
      if (p.spark === 1) { set(sx, sy - 1, o); set(sx, sy + 1, o); set(sx - 1, sy, o); set(sx + 1, sy, o); }
      else { set(sx - 1, sy - 1, o); set(sx + 1, sy - 1, o); set(sx - 1, sy + 1, o); set(sx + 1, sy + 1, o); }
    }
    return g;
  }

  const frameCache = new Map();
  function getFrame(p) {
    const key = settings.character + JSON.stringify(p);
    let fr = frameCache.get(key);
    if (!fr) {
      const grid = buildGrid(p);
      const c = document.createElement('canvas');
      c.width = GW * SCALE;
      c.height = GH * SCALE;
      const cx = c.getContext('2d');
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        if (!grid[y][x]) continue;
        cx.fillStyle = grid[y][x];
        cx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
      }
      fr = { canvas: c, grid };
      frameCache.set(key, fr);
    }
    return fr;
  }

  /** A square, crisp tray icon from the idle frame (cropped to his pixels). */
  function trayIconDataUrl() {
    const grid = xenoOn() && window.Xeno ? Xeno.grid({ mode: 'idle' })
      : buildGrid({ legs: 'stand', arms: 'down', eyes: 'open', mouth: null, face: 0, bob: 0, squash: 0 });
    let minX = GW, minY = GH, maxX = 0, maxY = 0;
    grid.forEach((row, y) => row.forEach((c, x) => { if (c) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); } }));
    const size = 64, w = maxX - minX + 1, h = maxY - minY + 1;
    const s = Math.floor(size / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const cx = c.getContext('2d');
    const ox = Math.floor((size - w * s) / 2), oy = Math.floor((size - h * s) / 2);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      if (!grid[y][x]) continue;
      cx.fillStyle = grid[y][x];
      cx.fillRect(ox + (x - minX) * s, oy + (y - minY) * s, s, s);
    }
    return c.toDataURL('image/png');
  }

  // ---------------------------------------------------------------- world
  const canvas = document.getElementById('buddy');
  const ctx = canvas.getContext('2d');
  const bubbleEl = document.getElementById('bubble');

  let displays = [{ id: 0, primary: true, wa: { x: 0, y: 0, width: window.screen.availWidth, height: window.screen.availHeight } }];
  const settings = {
    stayPut: false, napWhenAway: true, reactToApps: true, ccAlerts: true, ccSound: true, stretchMins: 50, waterMins: 75,
    caretakerLink: true, trackerBeeps: true, muted: false, character: 'claude', wick3d: false, excite: 'rarely',
    xenoNoises: true,
  };

  // ---------------------------------------------------------------- 3D Wick
  // Wick can also be drawn as a little 3D flame (wick3d.js, WebGL). Its look is driven by a handful of numbers
  // (squash, lean, turn, flare, eyes…) that ease toward targets set by his state, so poses blend instead of snapping.
  // Embers, sparks, smoke and the spark trail are particles in screen space, drawn on top on the 2D canvas.
  const canvas3d = document.getElementById('buddy3d');
  const w3 = window.Wick3D && canvas3d ? window.Wick3D.create(canvas3d) : null;
  const use3d = () => settings.character === 'wick' && settings.wick3d && !!(w3 && w3.ok);
  const W3 = { sx: 1, sy: 1, lean: 0, yaw: 0, flare: 1, open: 1, eyeY: 0, mouth: 0, dim: 0, ball: 0, scale: 1, gx: 0, gy: 0, eyeMode: 0 };
  let lookAt = null, lastRenderAt = 0, parts = [], emberAcc = 0, last3dState = '';

  /** Where each state wants the 3D flame to be. */
  function wick3dTarget(p) {
    const T = { sx: 1, sy: 1, lean: 0, yaw: (p.face || 0) * 0.35, flare: 1, open: 1, eyeY: 0, mouth: p.mouth === 'o' ? 1 : 0, dim: 0, ball: 0, scale: 1, eyeMode: 0 };
    const e = p.eyes || 'open';
    if (e === 'blink') T.open = 0.1;
    if (e === 'closed') T.eyeMode = 2;
    if (e === 'happy') T.eyeMode = 1;
    if (e === 'wide') T.open = 1.35;
    if (e === 'down') T.eyeY = -0.025;
    if (e === 'up') T.eyeY = 0.025;
    switch (p.st) {
      case 'walk': case 'patrol': T.yaw = (p.face || 0) * 0.6; T.lean = -(p.face || 0) * 0.28; T.sy = p.legs === 'walkA' ? 1.05 : 0.95; break;
      case 'sleep': T.scale = 0.62; T.dim = 1; T.eyeMode = 2; T.flare = 0.6; break;
      case 'waking': T.scale = 0.72; T.open = 1.35; break;
      case 'stretch': case 'nudgeStretch': if (p.arms === 'up') { T.sy = 1.22; T.flare = 1.3; } break;
      case 'wave': T.sx = p.arms === 'wave1' ? 1.15 : 1; T.sy = p.arms === 'wave1' ? 0.86 : 1.05; T.eyeMode = 1; break;
      case 'pet': case 'cheer': T.sy = 1.2; T.flare = 1.35; T.eyeMode = 1; break;
      case 'held': T.sy = 1.15 + 0.05 * Math.sin(now * 14); T.flare = 1.2; T.open = 1.35; break;
      case 'fall': T.sy = 1.22; T.flare = 1.4; T.open = 1.35; T.mouth = 1; break;
      case 'scan': T.sy = 1.1; T.open = 1.35; break;
      case 'land': T.sx = p.squash >= 2 ? 1.35 : p.squash === 1 ? 1.15 : 1; T.sy = p.squash >= 2 ? 0.6 : p.squash === 1 ? 0.85 : 1; break;
      case 'peek': if (p.squash) { T.scale = 0.75; T.sx = 1.1; } break;
      case 'alert': T.lean = 0.38 + 0.08 * Math.sin(now * 9); T.open = 1.35; T.mouth = 1; break;
      case 'burn': if (p.noteY == null) { T.sy = 1.3; T.flare = 1.45; T.eyeMode = 1; } else T.eyeY = 0.03; break;
      case 'leap': T.ball = 1; break;
      case 'think': T.eyeY = 0.03; break;
      default: break;
    }
    if (p.laptop) T.eyeY = -0.03;
    return T;
  }

  /** ox, oy: screen position of the 2D canvas's top-left (particles live in screen space so they trail behind him). */
  function render3d(p, dt, ox, oy) {
    const T = wick3dTarget(p);
    // eyes follow the cursor while it's near him
    T.gx = 0; T.gy = 0;
    if (lookAt && now - lookAt.t < 1.5 && !asleep() && T.eyeMode === 0) {
      const ex = 25 + 55, ey = (WIN_H - 70) + 70 - 70 * 0.3 * W3.sy * W3.scale;
      const dx = lookAt.x - ex, dy = ey - lookAt.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 40);
      T.gx = (dx / d) * k; T.gy = (dy / d) * k;
    }
    const ease = 1 - Math.exp(-dt / 0.09), quick = 1 - Math.exp(-dt / 0.03);
    for (const key of Object.keys(T)) {
      if (key === 'eyeMode') continue;
      W3[key] += (T[key] - W3[key]) * (key === 'open' || key === 'ball' ? quick : ease);
    }
    W3.eyeMode = T.eyeMode;
    w3.render({ ...W3, time: now });
    particles(p, dt, ox, oy);
  }

  // Sparkler rays for when he's a spark: thin streaks shooting out from the core in every direction, white-hot at
  // first, cooling to yellow and orange, some forking near the end. They live in canvas space so they fly with him.
  let rays = [], rayAcc = 0;
  const SPARK_CORE = { x: WIN_W / 2, y: WIN_H - 56 }; // where the spark sits in the window (0.8 world units up)
  const fxCanvas = document.getElementById('fx');
  const fx = fxCanvas.getContext('2d');
  {
    const s = Math.max(2, window.devicePixelRatio || 1);
    fxCanvas.width = WIN_W * s; fxCanvas.height = WIN_H * s;
    fx.scale(s, s);
  }
  function sparkler(dt, on) {
    fx.clearRect(0, 0, WIN_W, WIN_H);
    if (!on && !rays.length) return;
    if (on) {
      rayAcc += 230 * dt;
      while (rayAcc >= 1) {
        rayAcc -= 1;
        const a = rand(0, Math.PI * 2), sp = rand(120, 300);
        rays.push({ x: SPARK_CORE.x, y: SPARK_CORE.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rand(0.14, 0.34), fork: Math.random() < 0.4, gen: 0 });
      }
    }
    if (rays.length > 260) rays.splice(0, rays.length - 260);
    const born = [];
    fx.save();
    fx.globalCompositeOperation = 'lighter';
    fx.lineCap = 'round';
    rays = rays.filter((r) => {
      r.life += dt;
      if (r.life >= r.max) return false;
      const px = r.x, py = r.y;
      r.x += r.vx * dt; r.y += r.vy * dt;
      r.vx *= 0.97; r.vy = r.vy * 0.97 + 60 * dt; // slow and droop a little
      if (r.fork && r.life > r.max * 0.55 && r.gen === 0) { // split into two short twigs
        r.fork = false;
        for (const s of [-1, 1]) {
          const a = Math.atan2(r.vy, r.vx) + s * rand(0.4, 0.9), sp = Math.hypot(r.vx, r.vy) * 0.7;
          born.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rand(0.06, 0.14), fork: false, gen: 1 });
        }
      }
      const f = r.life / r.max;
      const tail = r.gen ? 0.04 : 0.075; // streak length, as seconds of travel
      fx.globalAlpha = 1 - f * f;
      fx.strokeStyle = f < 0.35 ? '#fffbe8' : f < 0.65 ? '#ffd36b' : '#ff8a2a';
      fx.lineWidth = r.gen ? 0.9 : 1.3;
      fx.beginPath();
      fx.moveTo(r.x - r.vx * tail, r.y - r.vy * tail);
      fx.lineTo(r.x, r.y);
      fx.stroke();
      return Math.abs(r.x - px) + Math.abs(r.y - py) > 0.01;
    });
    rays.push(...born);
    fx.restore();
  }

  function burst(x, y, n, kind) {
    for (let i = 0; i < n; i++) parts.push({ x: x + rand(-6, 6), y: y + rand(-4, 4), vx: rand(-70, 70), vy: rand(-110, -30), life: 0, max: rand(0.5, 1.0), kind });
  }

  function particles(p, dt, ox, oy) {
    const st = p.st;
    const tipX = ox + 55 + W3.lean * 45, tipY = oy + 70 - 70 * (0.6 + 0.3 * W3.flare) * W3.sy * W3.scale;
    if (st !== last3dState) {
      if (st === 'cheer' || st === 'pet') burst(tipX, tipY + 14, 14, 'spark');
      if (st === 'land') burst(ox + 55, oy + 62, 10, 'spark');
      last3dState = st;
    }
    if (st === 'burn' && b.burnLit && !b.burnBurst) { b.burnBurst = true; burst(tipX, tipY + 16, 26, 'spark'); burst(tipX, tipY + 16, 8, 'ash'); }
    if (st !== 'burn') b.burnBurst = false;
    // steady streams: embers off the tips, smoke when he's bent over, a trail when he's a spark
    const rate = W3.ball > 0.5 ? 50 : st === 'alert' ? 7 : W3.dim > 0.5 ? 1.2 : 3.5 + 7 * Math.max(0, W3.flare - 1);
    emberAcc += rate * dt;
    while (emberAcc >= 1) {
      emberAcc -= 1;
      if (W3.ball > 0.5) parts.push({ x: ox + 55 + rand(-3, 3), y: oy + 70 - 56 + rand(-3, 3), vx: 0, vy: 0, life: 0, max: rand(0.3, 0.55), kind: 'trail' });
      else if (st === 'alert') parts.push({ x: tipX + 6 + rand(-4, 4), y: tipY + 4, vx: rand(4, 14), vy: rand(-30, -16), life: 0, max: rand(0.8, 1.3), kind: 'smoke' });
      else parts.push({ x: tipX + rand(-12, 12), y: tipY + rand(4, 18), vx: rand(-6, 6), vy: rand(-36, -18), life: 0, max: rand(0.6, 1.2), kind: 'ember' });
    }
    sparkler(dt, W3.ball > 0.5);
    if (parts.length > 300) parts.splice(0, parts.length - 300);
    const fire = ['#fff0b0', '#ffc444', '#ff8a2a', '#e2552b'];
    parts = parts.filter((q) => {
      q.life += dt;
      if (q.life >= q.max) return false;
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind === 'spark') q.vy += 160 * dt;
      else if (q.kind === 'ash') { q.vy += 25 * dt; q.vx *= 0.98; }
      else if (q.kind !== 'trail') q.vy -= 10 * dt;
      const f = q.life / q.max;
      ctx.globalAlpha = q.kind === 'smoke' ? 0.55 * (1 - f) : 1 - f * f;
      ctx.fillStyle = q.kind === 'smoke' ? '#7a7a80' : q.kind === 'ash' ? '#9a948c' : fire[Math.min(3, Math.floor(f * 4))];
      const size = q.kind === 'smoke' ? 2 + 4 * f : q.kind === 'trail' ? 3 - 2 * f : q.kind === 'spark' ? 2 : 1.5;
      ctx.fillRect(q.x - ox - size / 2, q.y - oy - size / 2, size, size);
      return true;
    });
    ctx.globalAlpha = 1;
  }

  const b = { fx: 0, fy: 0, vx: 0, vy: 0, hop: 0, squash: 0, state: 'idle', t: 0, dur: 3, facing: 1, targetX: 0, greeting: 'hi!' };
  let now = 0;
  let nextBlink = 2, blinkUntil = 0;
  let idleSeconds = 0;
  let forcedNap = false, sleptAt = 0;
  let petCount = 0, lastPetAt = -9;
  let bubbleUntil = 0, bubbleText = '';
  let lastSaved = null;
  let pomo = { phase: 'off' };   // pomodoro state from the main process (see electron/main.cjs)
  let hovering = false;
  let hiddenByUser = false;  // "Hide" from the menu/tray: the window stays up, he just isn't drawn
  // what you're doing (from electron/main.cjs): kind = claude|code|mail|chat|video|browse|meeting|other
  let activity = { kind: 'other', inTerminal: false, since: 0, reacted: true };
  const lastReact = {};      // kind -> time of his last reaction to it
  let lastAnyReact = -999, nextChatter = 0, lastMailDay = '';
  // Claude Code (hooks -> main.cjs -> here)
  const ccWorking = new Map(); // session -> time it started working
  let ccAlert = null;          // { session, project, since, next } while a session is waiting on you
  let lastCcCheer = -999, lastCcStart = -999;
  // stretch / water nudges: seconds of keyboard/mouse activity since the last break / glass of water
  let activeSec = 0, waterSec = 0, nudge = null, lastNudgeAt = -999;
  const nudgeRepeat = { stretch: 0, water: 0 };
  // CA/RE/TKR (the ship's computer): link state from main.cjs, and his own stats for its readouts
  let ct = { connected: false, rect: null, inbox: 0, core: 'idle', coreDone: 0 };
  let trackBeepAt = 0;
  const stats = { pets: 0, naps: 0, scans: 0, born: Date.now(), day: new Date().toDateString() };
  let lastNudge = 0;
  let audioCtx = null;

  const rand = (a, b2) => a + Math.random() * (b2 - a);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function displayAt(x, y) {
    const inX = displays.filter((d) => x >= d.wa.x && x < d.wa.x + d.wa.width);
    const hit = inX.find((d) => y >= d.wa.y && y <= d.wa.y + d.wa.height + 4) || inX[0];
    if (hit) return hit;
    return displays.reduce((best, d) => {
      const dist = Math.min(Math.abs(x - d.wa.x), Math.abs(x - d.wa.x - d.wa.width));
      return !best || dist < best.dist ? { d, dist } : best;
    }, null).d;
  }
  const primary = () => displays.find((d) => d.primary) || displays[0];
  const currentWa = () => displayAt(b.fx, b.fy).wa;
  const groundY = () => { const wa = currentWa(); return wa.y + wa.height; };
  const walkBounds = () => { const wa = currentWa(), e = settings.character === 'xeno' ? XEDGE : EDGE; return [wa.x + e, wa.x + wa.width - e]; };

  const asleep = () => b.state === 'sleep';
  const airborne = () => b.state === 'held' || b.state === 'fall' || b.state === 'leap' || b.state === 'scan' || b.state === 'glide' || b.state === 'zoom'
    || b.state === 'climb' || b.state === 'cling' || b.state === 'lurk' || b.state === 'ventin' || b.state === 'invent' || b.state === 'ventrattle'
    || b.state === 'ventout' || b.state === 'edgepeek' || b.state === 'lfall' || offFloor();
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  /** Monitors that share a vertical edge with the one he's on: [{ d, dir: -1 (left) | 1 (right) }]. */
  function neighbours() {
    const cur = displayAt(b.fx, b.fy);
    const cb = cur.b || cur.wa;
    return displays
      .filter((d) => d !== cur)
      .map((d) => {
        const db = d.b || d.wa;
        const overlap = Math.min(cb.y + cb.height, db.y + db.height) - Math.max(cb.y, db.y);
        if (overlap < 100) return null;
        if (Math.abs(db.x - (cb.x + cb.width)) <= 4) return { d, dir: 1 };
        if (Math.abs(db.x + db.width - cb.x) <= 4) return { d, dir: -1 };
        return null;
      })
      .filter(Boolean);
  }

  // ---------------------------------------------------------------- Xeno, the alien
  // Pixel art built from a skeleton in xeno.js (36×22 at 3 px). Unlike the others he isn't stuck to the taskbar:
  // he crawls the whole edge of the screen (floor, walls, ceiling), drawn rotated onto whichever surface he's on.
  // b.surf says which; (b.fx, b.fy) is where his feet touch it. While he's off the floor, b.climb holds the
  // excursion: the screen's work area, direction round the edge (d), distance left on this leg and when to come down.
  const XSC = window.Xeno ? Xeno.SCALE : 2, XPW = (window.Xeno ? Xeno.W : 64) * XSC, XPH = (window.Xeno ? Xeno.H : 38) * XSC; // 128 × 76
  const XCORNER = 80;      // he starts bending round a corner this far from it (his feet's turning radius)
  const XEDGE = 66;        // and keeps this far from the screen's sides on the floor
  const PROWL_SPEED = 20, SPRINT_SPEED = 240, CLIMB_SPEED = 30, SCURRY_SPEED = 190, STALK_SPEED = 16, POUNCE_SPEED = 270;
  const PROWL_STRIDE = 34, SPRINT_STRIDE = 95; // px per gait cycle
  const VENT_SPEED = 50, VENT_DIVE = 170, VENT_WALKOFF = 70; // crawling pace in a vent (px/s), how far down, how far out
  // states that work off the floor (anything else makes him let go first: see setState)
  const SURF_OK = new Set(['climb', 'cling', 'lurk', 'hiss', 'ventin', 'invent', 'ventrattle', 'ventout', 'held', 'fall']);
  // Xeno doesn't talk. Only lines that tell you something (a timer, Claude Code needing you) still show.
  const XENO_INFO = /\d|needs you|waiting for you|click me|✓/;
  // states only Xeno uses (switching to another buddy mid-way drops him out of them)
  const XENO_STATES = ['climb', 'cling', 'lurk', 'ventin', 'invent', 'ventrattle', 'ventout', 'stalk', 'hiss', 'tailtrick', 'rise', 'freeze', 'still', 'edgepeek'];
  // out of sight: in a vent, or (ventrattle) about to come out of one; nothing of him to see or click
  const XHIDDEN = new Set(['invent', 'ventrattle']);
  // watching states: the head follows the cursor in sudden ticks (insect-like), the tail is frozen
  const XTICK = new Set(['still', 'lurk', 'cling', 'freeze', 'edgepeek']);
  // floor states he'll spin round in to face a cursor that's got behind him
  const XTURN = new Set(['still', 'idle', 'look', 'rise', 'sit', 'freeze', 'tailtrick', 'lurk', 'cling']);
  // where his feet sit in the window, per surface: bottom-centre, top-centre, left-middle, right-middle
  const XANCHOR = { floor: [WIN_W / 2, WIN_H], ceil: [WIN_W / 2, 0], left: [0, WIN_H / 2], right: [WIN_W, WIN_H / 2] };
  b.surf = 'floor'; b.rot = 0; b.flat = true; b.s = 0; b.climb = null; b.vent = 0; b.ventDist = 0; b.ventShift = 0; b.ventOpen = 0; b.ventIn = true; b.gait = 0; b.sprint = false;
  let ptr = null;          // the cursor anywhere on screen (main sends it ~10×/s while he's out)
  let ptrVel = { x: 0, y: 0 }; // how fast it's moving (px/s, smoothed)
  let lastHiss = -99, wasHovering = false, lastVent = -999;
  // Mood: b.agit (0 calm .. 1 furious) rises when you crowd him (hovering, poking, waving the cursor about near him,
  // picking him up) and ebbs away over a minute or two. Calm, he sits dead still and watches; worked up, he stalks,
  // lashes his tail, hisses sooner and in the end charges the cursor.
  b.agit = 0.15;
  // Head and tail: b.headP is the head's pitch as drawn (eased toward what the state wants, or snapped for a tick),
  // b.tickP/b.tickNext the pitch held between ticks; b.tailA the tail's aim; tailPh its sway clock.
  b.headP = 0; b.tickP = 0; b.tickNext = 0; b.tailA = 0.6; b.behind = 0; b.hesitate = 0;
  let tailPh = 0, tailBurst = 0, headAt = 0;
  // Sprites: built per pose by xeno.js and kept in a small cache (gait cycles and tail sways repeat). Each entry also
  // holds the skeleton it drew (xFrom blends out of it), and where his jaw tip and neck are.
  const xCache = new Map();
  let xCur = null, xShape = '', xFrom = null, xBlend0 = 0, xBlendDur = 0.25, xPrevMode = 'idle';

  const xenoOn = () => settings.character === 'xeno';
  const offFloor = () => b.surf !== 'floor' || (!!b.climb && !b.flat); // (half round a corner counts as off it)

  /**
   * The edge of a work area as one loop with rounded corners: s runs clockwise from the floor's right end
   * (floor ←, corner, left wall ↑, corner, ceiling →, corner, right wall ↓, corner). Each corner is a quarter
   * circle his feet sweep round (radius c) while his spine follows a tighter one (c - SPINE); s counts along
   * the spine, so his body keeps its length as it bends round. rot: how far he's turned (0 floor, π/2 left
   * wall, π ceiling, 3π/2 right wall). flat: his whole body is on one straight side (nothing bent).
   */
  const SURFS = ['floor', 'left', 'ceil', 'right'];
  function perim(wa) {
    const L = wa.x, R = wa.x + wa.width - 1, T = wa.y, B = wa.y + wa.height, c = XCORNER; // R - 1 so he counts as on this screen
    const fw = Math.max(1, R - L - 2 * c), wh = Math.max(1, B - T - 2 * c), A = (Math.PI / 2) * (c - 32);
    return { L, R, T, B, c, fw, wh, A, sLeft: fw + A, sCeil: fw + 2 * A + wh, sRight: 2 * fw + 3 * A + wh, P: 2 * fw + 2 * wh + 4 * A };
  }
  function perimAt(wa, s0) {
    const q = perim(wa), M = XPW / 2;
    let s = ((s0 % q.P) + q.P) % q.P;
    const lines = [[q.R - q.c, q.B, -1, 0], [q.L, q.B - q.c, 0, -1], [q.L + q.c, q.T, 1, 0], [q.R, q.T + q.c, 0, 1]];
    const mids = [[q.L + q.c, q.B - q.c], [q.L + q.c, q.T + q.c], [q.R - q.c, q.T + q.c], [q.R - q.c, q.B - q.c]];
    for (let i = 0; i < 4; i++) {
      const len = i % 2 ? q.wh : q.fw, [x0, y0, dx, dy] = lines[i];
      if (s < len) return { surf: SURFS[i], x: x0 + dx * s, y: y0 + dy * s, rot: (i * Math.PI) / 2, flat: s >= M && s <= len - M };
      s -= len;
      if (s < q.A || i === 3) { // round the corner: feet on the quarter circle, turning as he goes
        const f = (i + Math.min(1, s / q.A)) * (Math.PI / 2), [cx, cy] = mids[i];
        return { surf: SURFS[Math.round(f / (Math.PI / 2)) % 4], x: cx - q.c * Math.sin(f), y: cy + q.c * Math.cos(f), rot: f, flat: false };
      }
      s -= q.A;
    }
  }
  /** Put him at b.s on the climb's loop, facing the way he's going (once turned by rot, sprite +x points back along s). */
  function placeOnPerim() {
    const c = b.climb, at = perimAt(c.wa, b.s);
    b.surf = at.surf; b.fx = at.x; b.fy = at.y; b.rot = at.rot; b.flat = at.flat;
    b.facing = -c.d;
  }
  /**
   * Where his window goes (top-left) and where his feet are in it. On the floor and in vents: per XANCHOR.
   * Crawling round the edge: centred on his body but kept on the screen, so round a corner it sits in the
   * corner while he bends through it (on a straight side this comes out the same as XANCHOR).
   */
  function xPlace() {
    if (b.climb && !b.vent) {
      const wa = b.climb.wa, f = b.rot || 0;
      const wx = clamp(Math.round(b.fx + Math.sin(f) * 38 - WIN_W / 2), wa.x, wa.x + wa.width - 1 - WIN_W);
      const wy = clamp(Math.round(b.fy - Math.cos(f) * 38 - WIN_H / 2), wa.y, wa.y + wa.height - WIN_H);
      return { wx, wy, ax: b.fx - wx, ay: b.fy - wy };
    }
    const A = XANCHOR[b.surf];
    return { wx: Math.round(b.fx - A[0]), wy: Math.round(b.fy - A[1]), ax: A[0], ay: A[1] };
  }
  /** Off the wall: switch to floor coordinates without moving the window, so he can be carried or fall from there. */
  function unstick() {
    if (!offFloor()) return;
    const P = xPlace();
    b.surf = 'floor'; b.rot = 0; b.flat = true;
    b.fx = P.wx + WIN_W / 2; b.fy = P.wy + WIN_H;
    b.vent = 0;
  }
  function dropOff() {
    const side = b.surf === 'left' ? 1 : b.surf === 'right' ? -1 : 0;
    unstick();
    b.climb = null;
    b.vx = side * 160; b.vy = side ? -200 : 0; // walls: push off; ceiling: just let go
    return 'fall';
  }

  function startClimb(corner) {
    if (settings.stayPut) return false;
    const wa = currentWa(), q = perim(wa);
    if (corner) b.fx = q.L + q.c + 150; // test aid: start just short of the bottom-left corner, heading into it
    b.s = clamp(q.R - q.c - b.fx, 0, q.fw - 1);
    const toLeft = corner || Math.random() < 0.5;
    const toCorner = toLeft ? q.fw - b.s : b.s;
    b.climb = { wa, d: toLeft ? 1 : -1, left: toCorner + rand(150, 700), until: now + rand(15, 50), wasUp: false, fast: !corner && Math.random() < 0.3 };
    placeOnPerim();
    setState('climb');
    return true;
  }

  /** Clinging to a wall or the ceiling: crawl on, come back down, drop, or slip into a vent. */
  function nextClimbLeg() {
    const c = b.climb;
    xlog(`next leg on ${b.surf} ${Math.round(b.fx)},${Math.round(b.fy)} s=${Math.round(b.s)} wa=${c && c.wa.x}`);
    if (!c) return setState(dropOff());
    if (now < c.until && Math.random() < 0.65) {
      if (Math.random() < 0.3) c.d = -c.d;
      c.fast = Math.random() < 0.3; // a scurry, or a slow creep
      c.left = c.fast ? rand(250, 800) : rand(100, 380);
      return setState('climb');
    }
    const r = Math.random();
    if (b.surf === 'ceil' && b.flat && r < 0.3 && ptr && now - ptr.t < 1.5) { b.tickNext = now; return setState('lurk', rand(12, 30)); } // wait up here for it
    if (b.surf === 'ceil' && r < 0.6) { hiss(true); return setState(dropOff()); }
    if (r < 0.25 || (b.surf !== 'ceil' && r > 0.85)) {
      if ((b.surf === 'ceil' || r < 0.25) && now - lastVent > 30) return startVent(null);
      if (b.surf === 'ceil') return setState(dropOff());
      return setState(dropOff()); // leap off the wall
    }
    // crawl back down, whichever way round is shorter
    const q = perim(c.wa), s = ((b.s % q.P) + q.P) % q.P;
    const fwd = q.P - s, back = s - q.fw;
    c.d = fwd < back ? 1 : -1;
    c.left = Math.min(fwd, back) + rand(40, 220);
    c.until = 0;
    c.fast = Math.random() < 0.4;
    return setState('climb');
  }

  function startStalk() {
    if (!ptr || now - ptr.t > 1.5 || displayAt(ptr.x, ptr.y) !== displayAt(b.fx, b.fy)) return false;
    if (Math.abs(ptr.x - b.fx) < 150) return false;
    b.facing = ptr.x > b.fx ? 1 : -1;
    b.pounce = false; b.stalkFrozen = 0; b.ptrStill = 0;
    setState('stalk', rand(8, 16));
    return true;
  }

  /** Rear up and hiss, inner jaw out. force skips the cooldown (petting him on a wall, "Say hi"). */
  function startHiss(force) {
    if (XHIDDEN.has(b.state) || b.state === 'ventin' || b.state === 'ventout') return false; // not while he's in a vent
    if (!force && now - lastHiss < 8 - b.agit * 5) return false;
    lastHiss = now;
    b.hissStand = !offFloor() ? Math.random() < 0.45 : false;
    b.agit = Math.max(0, b.agit - 0.08); // gets it out of his system, a little
    hiss(false);
    setState('hiss', 1.5);
    return true;
  }

  // ---------------------------------------------------------------- Xeno's noises
  // All made on the fly with Web Audio (no sound files): a hiss with a throaty growl under it, clicking chitter,
  // slow breathing when you're right up close, and the clanks and rattles of something moving through the ducts.
  // Panned to where on your screens it's happening. Ambient ones (not the hiss) follow "Creepy noises", and nothing
  // plays during a call or a focus session.
  const xs = {
    ok(ambient) {
      if (settings.muted || inMeeting()) return false;
      if (ambient && (settings.xenoNoises === false || pomo.phase === 'focus' || hiddenByUser)) return false;
      try { audioCtx = audioCtx || new AudioContext(); return true; } catch { return false; }
    },
    pan(x) { // screen x → -0.8 (far left) .. 0.8 (far right) across all your monitors
      const lo = Math.min(...displays.map((d) => d.wa.x)), hi = Math.max(...displays.map((d) => d.wa.x + d.wa.width));
      return hi > lo ? clamp(((x - lo) / (hi - lo)) * 1.6 - 0.8, -0.8, 0.8) : 0;
    },
    out(vol, x) {
      const g = audioCtx.createGain();
      g.gain.value = vol;
      if (audioCtx.createStereoPanner) { const pn = audioCtx.createStereoPanner(); pn.pan.value = xs.pan(x ?? b.fx); g.connect(pn).connect(audioCtx.destination); } else g.connect(audioCtx.destination);
      return g;
    },
    noise(len, shape) {
      const sr = audioCtx.sampleRate, buf = audioCtx.createBuffer(1, Math.max(1, Math.floor(sr * len)), sr), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * shape(i / d.length);
      const s = audioCtx.createBufferSource();
      s.buffer = buf;
      return s;
    },
    hiss(quiet) {
      if (!xs.ok(false)) return;
      try {
        const t0 = audioCtx.currentTime, len = quiet ? rand(0.28, 0.45) : rand(0.7, 1.15), rasp = rand(18, 30);
        // breathy noise, raspy (a fast flutter through it), its pitch sliding down a little as it goes
        const s = xs.noise(len, (u) => Math.min(1, u * 14) * Math.pow(1 - u, 1.4) * (0.75 + 0.25 * Math.sin(u * len * rasp * Math.PI * 2)));
        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass'; bp.Q.value = rand(0.6, 1.1);
        bp.frequency.setValueAtTime(rand(3400, 4600), t0);
        bp.frequency.exponentialRampToValueAtTime(rand(2200, 3000), t0 + len);
        s.connect(bp).connect(xs.out(quiet ? 0.035 : 0.075));
        s.start(t0);
        if (!quiet) { // the growl under it: a low buzz, wobbling
          const o = audioCtx.createOscillator(), lp = audioCtx.createBiquadFilter(), g = xs.out(0), lfo = audioCtx.createOscillator(), lg = audioCtx.createGain();
          o.type = 'sawtooth'; o.frequency.value = rand(52, 74);
          lp.type = 'lowpass'; lp.frequency.value = 380;
          lfo.frequency.value = rand(16, 24); lg.gain.value = 0.012;
          lfo.connect(lg).connect(g.gain);
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(0.03, t0 + 0.08);
          g.gain.linearRampToValueAtTime(0, t0 + len * 0.9);
          o.connect(lp).connect(g);
          o.start(t0); lfo.start(t0); o.stop(t0 + len); lfo.stop(t0 + len);
        }
      } catch { /* no audio device */ }
    },
    chitter() { // a run of dry clicks, speeding up
      if (!xs.ok(true)) return;
      try {
        let t = audioCtx.currentTime;
        const n = 4 + Math.floor(Math.random() * 8), f = rand(1700, 3200), gap = rand(0.045, 0.08);
        for (let i = 0; i < n; i++) {
          const s = xs.noise(0.004, (u) => 1 - u), bp = audioCtx.createBiquadFilter();
          bp.type = 'bandpass'; bp.frequency.value = f * rand(0.9, 1.1); bp.Q.value = 6;
          s.connect(bp).connect(xs.out(0.05 * rand(0.6, 1)));
          s.start(t);
          t += gap * (1 - (i / n) * 0.5) * rand(0.7, 1.3);
        }
      } catch { /* no audio device */ }
    },
    breath(inhale) { // slow and wet, very quiet: only when you're right on top of him
      if (!xs.ok(true)) return;
      try {
        const len = inhale ? 1.3 : 1.6, s = xs.noise(len, (u) => Math.sin(u * Math.PI) * (inhale ? Math.sqrt(u) : 1 - u * 0.5));
        const lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = inhale ? 900 : 600;
        s.connect(lp).connect(xs.out(0.022));
        s.start();
      } catch { /* no audio device */ }
    },
    clank(x, vol = 1, hi = false) { // knocked metal: inharmonic partials ringing down, a click on top
      if (!xs.ok(true)) return;
      try {
        const t0 = audioCtx.currentTime, f0 = hi ? rand(380, 620) : rand(120, 240), g = xs.out(0.035 * vol, x);
        [[1, 0.5], [2.76, 0.28], [5.4, 0.14], [8.93, 0.07]].forEach(([m, d], i) => {
          const o = audioCtx.createOscillator(), og = audioCtx.createGain();
          o.type = 'sine'; o.frequency.value = f0 * m * rand(0.98, 1.02);
          og.gain.setValueAtTime(1 / (i + 1), t0);
          og.gain.exponentialRampToValueAtTime(0.001, t0 + d * (hi ? 0.4 : 1));
          o.connect(og).connect(g);
          o.start(t0); o.stop(t0 + d + 0.05);
        });
        const s = xs.noise(0.02, (u) => 1 - u), bp = audioCtx.createBiquadFilter();
        bp.type = 'highpass'; bp.frequency.value = 2000;
        s.connect(bp).connect(xs.out(0.03 * vol, x));
        s.start(t0);
      } catch { /* no audio device */ }
    },
  };
  function hiss(quiet) { xs.hiss(quiet); }

  // ---------------------------------------------------------------- Xeno's mood, eyes and hunting
  /** Every frame: his temper settles; the cursor crowding him (close, fast) winds it up. */
  function tickMood(dt) {
    const rest = 0.12; // left alone he settles to a low simmer, never quite nothing
    b.agit += (b.agit > rest ? -1 : 0.25) * Math.min(Math.abs(b.agit - rest), dt / 110);
    const fresh = ptr && now - ptr.t < 1;
    if (fresh && !asleep() && !XHIDDEN.has(b.state)) {
      const d = Math.hypot(ptr.x - b.fx, ptr.y - (b.fy - 30)), sp = Math.hypot(ptrVel.x, ptrVel.y);
      if (d < 320) b.agit += dt * (sp / 2600) * (1 - d / 320);   // waving it about in his face
      if (d < 130) b.agit += dt * 0.035;                         // just hanging about too close
    }
    b.agit = clamp(b.agit, 0, 1);
  }
  const winding = (amt) => { b.agit = clamp(b.agit + amt, 0, 1); };

  /** The surface's rotation he's drawn at (floor 0, left wall π/2, ceiling π, right wall -π/2), even mid-corner. */
  const xAngle = () => (b.climb && !b.vent ? b.rot || 0 : SURF_ROT[b.surf]);
  /** A screen point in his own frame: feet at (0, 0), facing +x, his back toward -y (sprite pixels). */
  function xLocal(sx, sy) {
    const a = -xAngle(), dx = sx - b.fx, dy = sy - b.fy;
    return [(dx * Math.cos(a) - dy * Math.sin(a)) * b.facing, dx * Math.sin(a) + dy * Math.cos(a)];
  }
  /** And back: a point in his frame to the screen. */
  function xScreen(lx, ly) {
    const a = xAngle(), x = lx * b.facing;
    return [b.fx + x * Math.cos(a) - ly * Math.sin(a), b.fy + x * Math.sin(a) + ly * Math.cos(a)];
  }
  const cellLocal = (c) => [c[0] * XSC + XSC / 2 - XPW / 2, c[1] * XSC + XSC / 2 - XPH]; // a sprite cell → his frame
  const basePitches = {};
  const basePitch = (mode) => (basePitches[mode] ??= window.Xeno ? Xeno.layout({ mode }).pitch : 0);

  /**
   * Where the cursor is, seen from his head and his tail: { look (head pitch that would face it, absolute), tail
   * (tail aim angle: 0 straight back, π/2 straight up, more = over his back), behind, dist }, or null if it's not
   * around (stale, on another screen, too far).
   */
  function xAim() {
    if (!ptr || now - ptr.t > 1.2 || displayAt(ptr.x, ptr.y) !== displayAt(b.fx, b.fy)) return null;
    const [lx, ly] = xLocal(ptr.x, ptr.y);
    const nk = xCur ? cellLocal(xCur.neck) : [20, -42];
    const vx = lx - nk[0], vy = ly - nk[1], dist = Math.hypot(vx, vy);
    if (dist > 700) return null;
    const hip = xCur ? xCur.layout.hip : [13, 12.2];
    const tr = cellLocal([(hip[0] - 1.3) * 1.75, (hip[1] - 0.5) * 1.75 + 6]);
    return { look: Math.atan2(vy, vx) - 0.15, tail: Math.atan2(-(ly - tr[1]), -(lx - tr[0])), behind: vx < -12, dist };
  }

  /** Dead still, watching: no breath, the tail frozen, the head snapping to follow the cursor now and then. */
  function startStill(dur) {
    b.stillLow = Math.random() < 0.5 + b.agit * 0.4; // pressed low to the ground, or up and alert
    b.tickNext = now;
    setState('still', dur ?? rand(6, 18) * (1.25 - b.agit * 0.6));
    return true;
  }

  /** Charge the cursor: burst toward it along the floor and pull up just short, jaws open. */
  function startCharge() {
    if (!ptr || now - ptr.t > 1 || offFloor() || displayAt(ptr.x, ptr.y) !== displayAt(b.fx, b.fy)) return false;
    const dx = ptr.x - b.fx;
    if (Math.abs(dx) < 140 || ptr.y < groundY() - 320) return false;
    b.facing = dx > 0 ? 1 : -1;
    setState('stalk', 10);
    b.t = 1; b.pounce = true; b.stalkFrozen = 0;
    return true;
  }

  /**
   * Ambush: scurry up the nearer way round to the ceiling right above the cursor, and lurk there.
   * test aid: anyway = go even if the cursor isn't about (straight up over where he is).
   */
  function startAmbush(anyway) {
    if (settings.stayPut || offFloor()) return false;
    const fresh = ptr && now - ptr.t < 1.5 && displayAt(ptr.x, ptr.y) === displayAt(b.fx, b.fy);
    if (!fresh && !anyway) return false;
    const wa = currentWa(), q = perim(wa), M = XPW / 2 + 6;
    const x = fresh ? ptr.x : b.fx;
    b.s = clamp(q.R - q.c - b.fx, 0, q.fw - 1);
    const sT = q.sCeil + clamp(x - (q.L + q.c), M, q.fw - M);
    const viaLeft = sT - b.s, viaRight = b.s + (q.P - sT);
    const d = viaLeft <= viaRight ? 1 : -1;
    b.climb = { wa, d, left: Math.min(viaLeft, viaRight), until: now + rand(40, 90), wasUp: false, fast: true, ambush: true };
    placeOnPerim();
    setState('climb');
    return true;
  }

  /**
   * Can't peek in from this side of the work area: another screen touches it there, or the taskbar's on that side
   * (either way the part of him round the edge would show).
   */
  function edgeShared(wa, side) {
    const x = side < 0 ? wa.x : wa.x + wa.width, own = displays.find((d) => d.wa === wa), ob = own && own.b;
    if (ob && (side < 0 ? ob.x !== wa.x : ob.x + ob.width !== wa.x + wa.width)) return true;
    return displays.some((d) => {
      if (d.wa === wa) return false;
      const db = d.b || d.wa, over = Math.min(wa.y + wa.height, db.y + db.height) - Math.max(wa.y, db.y);
      return over > 0 && (side < 0 ? Math.abs(db.x + db.width - x) <= 4 : Math.abs(db.x - x) <= 4);
    });
  }
  /**
   * Peek in from the side of the screen: just his head round the edge, low, watching. Then he either slips away
   * again (back into the ducts) or creeps on in. side: -1 the left edge, 1 the right.
   */
  function startEdgePeek(wa, side) {
    b.climb = null; b.surf = 'floor'; b.rot = 0; b.flat = true;
    const edge = side < 0 ? wa.x : wa.x + wa.width;
    b.facing = -side; // into the screen
    b.peek = { edge, side, out: edge + side * 110, in: edge + side * 34, phase: 'in' };
    b.fx = b.peek.out; b.fy = wa.y + wa.height;
    b.tickNext = now;
    setState('edgepeek', rand(3, 7));
    return true;
  }

  /** Your cursor just came onto him: hiss, or (up a wall, or calm) as likely as not slip away down a vent. */
  function xHovered() {
    winding(0.18);
    const st = b.state;
    if (st === 'edgepeek' && b.peek && b.peek.phase !== 'back') { b.peek.phase = 'back'; xs.hiss(true); return; } // seen: gone
    if (!['idle', 'look', 'sit', 'walk', 'cling', 'lurk', 'stalk', 'track', 'tailtrick', 'rise', 'freeze', 'still'].includes(st)) return;
    if (offFloor() && b.flat && now - lastVent > 15 && Math.random() < 0.45) { startVent(null); return; }
    if (!offFloor() && !settings.stayPut && b.agit < 0.3 && now - lastVent > 30 && Math.random() < 0.15) { startVent(null); return; }
    if (Math.random() < 0.55 + b.agit * 0.4) startHiss(false);
  }

  /** Ambient noises: a chitter now and then while he's hunting or watching; breathing if you're right on top of him. */
  let nextChitter = 0, breathAt = 0, breathIn = true;
  function xAmbient(dt) {
    if (asleep() || XHIDDEN.has(b.state)) return;
    const st = b.state;
    if (now >= nextChitter && ['stalk', 'lurk', 'still', 'cling', 'edgepeek', 'freeze'].includes(st) && Math.random() < dt * (0.04 + b.agit * 0.12)) {
      xs.chitter();
      nextChitter = now + rand(6, 14);
    }
    const near = ptr && now - ptr.t < 1 && Math.hypot(ptr.x - b.fx, ptr.y - (b.fy - 40)) < 150;
    if (near && now >= breathAt && !['hiss', 'walk', 'climb', 'held', 'fall', 'ventin', 'ventout'].includes(st)) {
      xs.breath(breathIn);
      breathAt = now + (breathIn ? 1.5 : 1.9) * (1 - b.agit * 0.35);
      breathIn = !breathIn;
    } else if (!near) breathIn = true;
  }

  /**
   * Slip into a vent here and come out of one elsewhere: this screen, or destId's (how he visits the other screen).
   * away: seconds he spends out of sight in the ducts first (default: a while; you'll hear him moving about).
   */
  function startVent(destId, away) {
    if (asleep() || (b.climb && !b.flat)) return false; // not half round a corner
    b.ventAway = away ?? rand(12, 55) * (1.15 - b.agit * 0.5);
    const dest = destId != null ? displays.find((d) => d.id === destId) : displayAt(b.fx, b.fy);
    if (!dest) return false;
    if (b.homeId == null) b.homeId = displayAt(b.fx, b.fy).id;
    b.ventTo = dest.id;
    lastVent = now;
    xlog(`vent in at ${b.surf} ${Math.round(b.fx)},${Math.round(b.fy)} -> display ${dest.id} (${dest.wa.x})`);
    hush();
    b.ventDist = 0; b.ventShift = 0;
    setState('ventin', 99); // ends once he's all the way down
    return true;
  }
  /**
   * Where he'll come out: on the floor, or up a wall / on the ceiling to carry on climbing from there. Now and then
   * (peek allowed) he doesn't use a vent at all but peeks in round the side of the screen: returns true then.
   */
  function ventArrive(peek) {
    const dest = displays.find((d) => d.id === b.ventTo) || displayAt(b.fx, b.fy);
    const wa = dest.wa, q = perim(wa), r = Math.random();
    b.climb = null;
    if (peek && !settings.stayPut && Math.random() < 0.3) {
      const sides = [-1, 1].filter((s) => !edgeShared(wa, s));
      if (sides.length) { startEdgePeek(wa, pick(sides)); xlog(`peek in at ${dest.id} side ${b.peek.side}`); return true; }
    }
    if (r < 0.55 || settings.stayPut) {
      b.surf = 'floor';
      b.facing = Math.random() < 0.5 ? 1 : -1;
      b.fx = rand(wa.x + XEDGE, wa.x + wa.width - XEDGE - VENT_WALKOFF) + (b.facing < 0 ? VENT_WALKOFF : 0);
      b.fy = wa.y + wa.height;
    } else {
      b.climb = { wa, d: Math.random() < 0.5 ? 1 : -1, left: 0, until: now + rand(10, 40), wasUp: true, fast: false };
      b.s = r < 0.75 ? q.sCeil + rand(0.15, 0.85) * q.fw // ceiling
        : r < 0.875 ? q.sLeft + rand(0.2, 0.8) * q.wh : q.sRight + rand(0.2, 0.8) * q.wh; // left / right wall
      placeOnPerim();
    }
    xlog(`vent out on ${dest.id} (${wa.x}) ${b.surf} ${Math.round(b.fx)},${Math.round(b.fy)}`);
    return false;
  }
  function xlog(m) { if (desk && desk.log) desk.log(`${b.state} ${m}`); }

  // ---------------------------------------------------------------- Xeno's life cycle
  // Optional ("Start from an egg" / "Lay an egg now"). An egg sits on the taskbar; bring the cursor near and it opens,
  // and the clinger inside leaps onto your pointer (main moves a little window of its own with the cursor) and rides it
  // for a few minutes. Then it shakes, a larva bursts out and drops to the floor with the dead clinger, screeches,
  // slithers off, and grows up in two molts (each leaving a see-through shed skin) into the adult Xeno, exactly as he
  // is. Sprites: xenolife.js; the young stages are xeno.js drawn smaller and paler. b.life says where he is:
  // egg | hug | burst | larva | young1 | young2, or null once grown. Until he's young1 his usual behaviour is off.
  const LIFE_STATES = new Set(['egg', 'hatch', 'eggshell', 'hugging', 'convulse', 'popwait', 'lfall', 'lscreech', 'lslither', 'lpause', 'molt']);
  const EGG_NEAR = 110, EGG_STIR = 0.6, EGG_MOUTH = 42; // how close the cursor must come (px), for how long (s); the egg's mouth above the floor
  const LARVA_SPEED = 95, CORPSE_DX = 34, HUSK_LIFE = 7;
  const lifeBusy = () => b.life != null && b.life !== 'young1' && b.life !== 'young2';
  const hugSecs = () => settings.hugSecs || (settings.hugMinutes || 5) * 60;
  const growSecs = () => settings.growSecs || rand(22, 32);
  const q12 = (v) => Math.floor((((v % 1) + 1) % 1) * 12) / 12;
  const lifeSprites = new Map();
  let corpse = null, husk = null, lastLifeReport = -99;
  b.life = null; b.hugLeft = 0;

  /** Tell main where the life cycle is (it remembers an egg or a cursor ride across restarts, and words the menu). */
  function reportLife() {
    lastLifeReport = now;
    if (desk && desk.setLife) desk.setLife({ stage: b.life, left: b.hugLeft || 0 });
  }

  /** A grid as a canvas at XSC px per cell; crop trims it to its own pixels (for sprites that don't sit on the bottom row). */
  function gridCanvas(g, crop) {
    let x0 = 0, y0 = 0, x1 = g[0].length - 1, y1 = g.length - 1;
    if (crop) {
      x0 = g[0].length; y0 = g.length; x1 = -1; y1 = -1;
      g.forEach((row, y) => row.forEach((c, x) => { if (c) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
      if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
    }
    const c = document.createElement('canvas');
    c.width = (x1 - x0 + 1) * XSC; c.height = (y1 - y0 + 1) * XSC;
    const cx = c.getContext('2d');
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!g[y][x]) continue;
      cx.fillStyle = g[y][x];
      cx.fillRect((x - x0) * XSC, (y - y0) * XSC, XSC, XSC);
    }
    return { canvas: c, w: c.width, h: c.height };
  }
  function lifeSprite(key, make, crop) {
    let s = lifeSprites.get(key);
    if (!s) {
      if (lifeSprites.size > 300) lifeSprites.clear();
      s = gridCanvas(make(), crop);
      lifeSprites.set(key, s);
    }
    return s;
  }

  /** Lay an egg where he is (whatever stage he was at): it waits on the floor for the cursor. */
  function startEgg() {
    if (!xenoOn()) return;
    endHug();
    unstick();
    b.climb = null; b.vent = 0; b.ventDist = 0; b.ventShift = 0; b.sprint = false; b.vx = b.vy = 0; b.squash = 0; b.hop = 0;
    drag = null;
    if (asleep() && desk) desk.setSleeping(false);
    b.fx = clamp(b.fx, ...walkBounds());
    b.life = 'egg'; b.eggStir = 0; b.hugLeft = 0;
    corpse = null; husk = null;
    hush();
    setState('egg');
    b.fy = groundY();
    reportLife();
  }

  function hatch() { if (b.state === 'egg') { hiss(true); setState('hatch', 1); } }

  function endHug() { if (desk && desk.hugStop) desk.hugStop(); }

  /** The larva burst out where the pointer was: it drops to the floor, the dead clinger beside it. */
  function onHugEnded(c) {
    if (b.life !== 'hug') return;
    b.life = 'burst';
    const d = displayAt(c.x, c.y), wa = d.wa;
    b.facing = c.x > wa.x + wa.width / 2 ? -1 : 1; // it makes for the middle of the screen
    b.fx = clamp(c.x, wa.x + XEDGE, wa.x + wa.width - XEDGE);
    b.fy = Math.min(c.y + 16, wa.y + wa.height);
    b.vx = b.facing * rand(30, 80); b.vy = -rand(80, 160);
    corpse = { dx: -b.facing * CORPSE_DX }; // falls alongside, then lies where it lands
    setState('lfall');
    reportLife();
  }

  function startSlither() {
    const [lo, hi] = walkBounds();
    if ((b.facing > 0 && hi - b.fx < 80) || (b.facing < 0 && b.fx - lo < 80)) b.facing = -b.facing;
    setState('lslither', rand(1.4, 2.2));
  }

  /** A growth spurt is over: leave the old skin behind, one size up (or fully grown). */
  function finishMolt() {
    const was = b.life;
    const g = was === 'larva' ? XenoLife.larva({ mode: 'slither', ph: q12(b.gait) }).grid : Xeno.grid(xenoPose({}));
    const hc = gridCanvas(XenoLife.husk(g));
    husk = { canvas: hc.canvas, w: hc.w, h: hc.h, x: b.fx, y: b.fy, facing: b.facing, t: now };
    b.life = was === 'larva' ? 'young1' : was === 'young1' ? 'young2' : null;
    b.lifeUntil = now + growSecs();
    xCache.clear(); xFrom = null;
    reportLife();
    if (!b.life) startHiss(true); // grown
    else setState('idle', rand(1.5, 3));
  }

  /** "Skip to grown up": straight to the adult, wherever things were. */
  function growUpNow() {
    const early = lifeBusy();
    endHug();
    b.life = null; corpse = null; husk = null;
    xCache.clear(); xFrom = null;
    if (early) { b.vx = b.vy = 0; b.fx = clamp(b.fx, ...walkBounds()); b.fy = groundY(); }
    reportLife();
    startHiss(true);
  }

  function drawHusk(wx, wy) {
    if (!husk) return;
    const age = now - husk.t;
    if (age > HUSK_LIFE) { husk = null; return; }
    ctx.save();
    ctx.globalAlpha = clamp((HUSK_LIFE - age) / 3, 0, 1);
    ctx.translate(Math.round(husk.x - wx), Math.round(husk.y - wy));
    if (husk.facing < 0) ctx.scale(-1, 1);
    ctx.drawImage(husk.canvas, -husk.w / 2, -husk.h);
    ctx.restore();
  }

  /** The early stages, drawn on the floor: egg, the larva (with the dead clinger falling beside it, then drying out). */
  function drawLife() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const A = XANCHOR.floor, wx = Math.round(b.fx - A[0]), wy = Math.round(b.fy - A[1]), st = b.state;
    drawHusk(wx, wy);
    if (corpse) {
      const age = corpse.fade ? now - corpse.fade : 0, a = clamp(1 - (age - 1) / 2.5, 0, 1);
      if (a <= 0) corpse = null;
      else {
        const dry = age > 0.8, s = lifeSprite(dry ? 'corpse-dry' : 'corpse', () => (dry ? XenoLife.husk(XenoLife.clinger({ mode: 'curl' }).grid) : XenoLife.clinger({ mode: 'curl' }).grid), true);
        const cx = corpse.x != null ? corpse.x - wx : A[0] + corpse.dx, cy = corpse.y != null ? corpse.y - wy : A[1];
        ctx.globalAlpha = a;
        ctx.drawImage(s.canvas, Math.round(cx - s.w / 2), Math.round(cy - s.h));
        ctx.globalAlpha = 1;
      }
    }
    let s = null, alpha = 1, flip = false, shake = 0;
    if (st === 'egg' || st === 'hatch' || st === 'eggshell') {
      const stir = st === 'egg' && b.eggStir > 0;
      const pulse = Math.floor(((Math.sin(now * (stir ? 7 : 1.6)) + 1) / 2) * 5) / 5; // slow breathing; quick when something comes near
      const open = st === 'hatch' ? Math.round(smooth(b.t / 0.9) * 12) / 12 : st === 'eggshell' ? 1 : 0;
      const quiver = stir && b.eggStir > 0.25 ? (Math.floor(now / 0.06) % 2 ? 1 : -1) : 0;
      const empty = st === 'eggshell';
      s = lifeSprite(`egg${open}|${pulse}|${quiver}|${empty}`, () => XenoLife.egg({ open, pulse, quiver, empty }).grid);
      if (st === 'eggshell') alpha = clamp((b.dur - b.t) / 2, 0, 1);
    } else if (b.life === 'burst' || b.life === 'larva') {
      let pose;
      if (st === 'lfall') pose = { mode: 'coil', mouth: b.t < 0.5 ? 1 : 0 };
      else if (st === 'lscreech') pose = { mode: 'rear', mouth: b.t > 0.25 && b.t < 1.5 ? 1 : 0 };
      else if (st === 'lpause') pose = { mode: 'rear', mouth: 0 };
      else pose = { mode: 'slither', ph: q12(b.gait) };
      s = lifeSprite('larva' + JSON.stringify(pose), () => XenoLife.larva(pose).grid);
      flip = b.facing < 0;
      if (st === 'molt') shake = Math.round(Math.sin(now * 55));
    }
    if (s) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(A[0] + shake, A[1]);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(s.canvas, -s.w / 2, -s.h);
      ctx.restore();
    }
    if (!document.body.classList.contains('xs-floor')) {
      document.body.classList.remove('xs-ceil', 'xs-left', 'xs-right');
      document.body.classList.add('xs-floor');
    }
  }


  /** The xeno.js pose for his current state. base: the generic pose (for the laptop and the Claude spark). */
  function xenoPose(base) {
    const st = b.state, k = Math.floor(now / 0.22) % 2, ag = b.agit;
    // breathing quickens as he gets worked up; the tail sways on its own clock (see tickTail)
    const p = { mode: 'idle', tp: Math.floor(((tailPh % 1) + 1) % 1 * 24) / 24, k, breathe: Math.floor(now * (0.5 + ag * 1.3)) % 2 };
    const ph = Math.floor((((b.gait % 1) + 1) % 1) * 16) / 16;
    const gaitMode = (fast) => { p.mode = fast ? 'gallop' : 'prowl'; p.ph = ph; delete p.breathe; };
    const aim = xAim();
    let track = 0; // 0 no, 1 smooth, 2 in ticks
    switch (st) {
      case 'walk':
        gaitMode(b.sprint);
        if (b.hesitate > 0) { track = 2; p.stride = 1.6; } // caught mid-step, head snapping round
        break;
      case 'patrol': gaitMode(false); break;
      case 'climb': gaitMode(b.climb && b.climb.fast); if (b.hesitate > 0) track = 2; break;
      case 'ventin': case 'ventout': gaitMode(false); break;
      case 'stalk':
        if (b.pounce) { gaitMode(true); p.jaw = 1; break; }
        p.mode = 'crouch'; p.tail = 'low';
        if (b.stalkMove) { p.ph = ph; p.stride = 1.5; } else { p.pitch = -0.12; delete p.breathe; }
        track = b.stalkFrozen > 0 ? 2 : 1;
        if (b.stalkFrozen > 0) p.tp = 0;
        break;
      case 'still': case 'freeze': case 'lurk': case 'cling': case 'edgepeek': {
        // pressed low or up and alert; no breath at all; tail frozen, or (worked up) aimed at you like a sting
        p.mode = st === 'edgepeek' || st === 'freeze' || (st === 'still' && b.stillLow) || st === 'lurk' ? 'crouch' : 'idle';
        delete p.breathe;
        p.tail = p.mode === 'crouch' ? 'low' : 'up';
        if ((st === 'lurk' && b.lurkMove) || (st === 'edgepeek' && b.peek && b.peek.phase !== 'watch')) { p.ph = ph; p.stride = b.peek && b.peek.phase === 'back' ? 2.4 : 1.4; }
        if (aim && ag > 0.35 && st !== 'edgepeek') { p.tail = 'aim'; p.tailAim = Math.round(b.tailA * 10) / 10; }
        track = 2;
        if (st === 'edgepeek' && b.peek && b.peek.phase === 'back') track = 0;
        break;
      }
      case 'land': case 'track': p.mode = 'crouch'; p.tail = 'low'; track = 1; break;
      case 'hiss': case 'wave': case 'alert': {
        p.mode = b.hissStand ? 'stand' : 'rear';
        p.jaw = st === 'alert' ? (k ? 1 : 0) : b.t < 0.1 ? 0 : b.t > 0.4 && b.t < 0.85 ? 2 : 1; // the inner jaw shoots out
        p.lift = b.t > 0.3 && b.t < 1.1 ? 1 : 0;
        p.tail = 'lash';
        if (b.hissStand) p.pitch = -0.2;
        if (st === 'hiss') track = 1;
        break;
      }
      case 'cheer': p.mode = 'stand'; p.tail = 'lash'; p.pitch = -0.25; delete p.breathe; break;
      case 'catch': p.mode = 'rear'; p.jaw = 1; p.lift = 0.5; p.tail = 'lash'; break; // jaws open for whatever you're dragging over
      case 'rise': case 'look': // up on his hind legs, surveying: head turning up and down (or onto you), a sniff now and then
        p.mode = 'stand';
        p.pitch = [-0.25, 0.05, -0.1, 0.15][Math.floor(b.t / 1.1) % 4];
        if (Math.floor(b.t / 0.18) % 9 === 4) p.jaw = 1; // a silent jaw twitch
        track = 1;
        break;
      case 'think': p.mode = 'stand'; p.pitch = 0.2; break;
      case 'stretch': case 'nudgeStretch':
        if ((st === 'stretch' ? b.t : b.t % 2.4) < 1.5) { p.mode = 'rear'; p.lift = 1; } else p.tail = 'raised';
        break;
      case 'pet': p.pitch = -0.15; p.jaw = b.t > 0.2 && b.t < 0.7 ? 2 : b.t < 0.9 ? 1 : 0; break; // the inner-jaw snap
      case 'held': p.mode = 'dangle'; p.jaw = 1; p.tail = 'dangle'; p.tp = Math.floor(((now * 1.8) % 1) * 24) / 24; break; // thrashing
      case 'fall':
        if (b.ambushDrop) { p.mode = 'rear'; p.lift = 1; p.jaw = 2; p.tail = 'stream'; break; } // dropping onto you, claws first
        p.mode = 'dangle'; p.jaw = 1;
        break;
      case 'scan': p.mode = 'dangle'; p.jaw = 0; break;
      case 'leap': p.mode = 'dangle'; break;
      case 'sit': case 'sip': case 'waking': p.mode = 'rest'; if (st === 'waking') p.pitch = -0.25; else track = 1; break;
      case 'work': case 'help': {
        p.mode = 'rest'; p.laptop = true;
        const typing = base.arms === 'type1' || base.arms === 'type2';
        p.k = typing ? (base.arms === 'type1' ? 1 : 0) : 0;
        if (!typing) p.pitch = -0.1;
        break;
      }
      case 'sleep': p.mode = 'sleep'; p.tp = 0; p.breathe = Math.floor(now * 0.4) % 2; break;
      case 'molt': p.mode = 'crouch'; p.tail = 'low'; p.jaw = b.t > 1 ? 1 : 0; break; // a growth spurt: hunched, shuddering
      case 'tailtrick': // tail tricks: raise it, tap tap tap, a lash, then back
        if (b.t < 0.8) p.tail = 'raised';
        else if (b.t < 2.4) p.tail = 'tap';
        else if (b.t < 3.2) { p.tail = 'lash'; p.tp = Math.floor(((now * 1.6) % 1) * 12) / 12; }
        track = 1;
        break;
      default: track = 1; // idle
    }
    // the head: onto the cursor (smoothly, or in sudden ticks), turning round if it's got behind him
    if (track) {
      const turnable = XTURN.has(st) && !b.lurkMove && !(b.peek);
      if (aim && aim.behind && turnable) { b.behind = b.behind || now; if (now - b.behind > 0.5) { b.facing = -b.facing; b.behind = 0; b.tickNext = now; } } // spins round: no turning animation, just suddenly facing you
      else b.behind = 0;
      const want = aim && !aim.behind ? clamp(aim.look - basePitch(p.mode), -0.95, 0.65) : null;
      if (track === 2) {
        if (now >= b.tickNext) { // a tick: snap to it (or to somewhere new), then hold dead still
          b.tickP = (want ?? rand(-0.45, 0.3)) + rand(-0.07, 0.07);
          b.tickNext = now + rand(0.45, 2.4) * (1.1 - ag * 0.6);
        }
        p.pitch = b.tickP; p.snap = 1;
      } else if (want != null) p.pitch = want * 0.85 + (p.pitch || 0) * 0.15;
      if (aim) p.tailAimWant = aim.tail;
    }
    if (base.spark) p.spark = base.spark;
    if (b.life === 'young1') { p.size = 0.6; p.pale = 1; } else if (b.life === 'young2') { p.size = 0.8; p.pale = 0.5; } // still growing
    return p;
  }

  /** The tail's sway clock: frozen while he's still, a lazy sway when calm, whipping when he's worked up, odd twitches. */
  function tickTail(dt) {
    const st = b.state;
    let rate = st === 'walk' || st === 'climb' || st === 'patrol' ? 0.42 : st === 'stalk' ? 0.22 : st === 'hiss' || st === 'cheer' || st === 'alert' ? 1.4
      : XTICK.has(st) ? 0 : 0.08 + b.agit * 0.6;
    if (tailBurst > 0) { tailBurst -= dt; rate = 1.3; }
    else if (XTICK.has(st) && Math.random() < dt * (0.03 + b.agit * 0.25)) tailBurst = rand(0.25, 0.6); // a twitch of the tip
    tailPh += rate * dt;
  }

  /** A foot held mid-air for a moment as he prowls or creeps (head snapping round); true while it's held. */
  function xHesitate(dt) {
    if (b.hesitate > 0) { b.hesitate -= dt; return true; }
    const g = ((b.gait % 1) + 1) % 1, was = b.lastG;
    b.lastG = g;
    if (was != null && was < 0.78 && g >= 0.78 && Math.random() < 0.12 + b.agit * 0.12) { b.hesitate = rand(0.3, 0.9); b.tickNext = now; return true; }
    return false;
  }

  const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
  // Vents: his spine follows a path that runs flat along the surface and then bends smoothly down into the hole
  // (going in) or up out of it (coming out). He's drawn in 2 px strips, each placed and turned to follow that path,
  // so his body pours over the edge like a cat's instead of tipping in as one stiff piece. Path coordinates are
  // along the surface from where the vent started; b.ventDist is how far along it his body has got, and
  // b.ventShift how far the window has followed him (on the way out), so he never walks off his own canvas.
  const SPINE = 32, BEND = 30, BEND_ANGLE = 1.15, HOLE_X = 34, HOLE_W = 40, STRIP = 2;
  const ventPaths = {};
  function ventPath(into) {
    const key = into ? 'in' : 'out';
    if (ventPaths[key]) return ventPaths[key];
    const N = 801, OFF = 400, x = new Float32Array(N), y = new Float32Array(N), a = new Float32Array(N);
    const ang = (s) => (into ? BEND_ANGLE * smooth(s / BEND) : -BEND_ANGLE * smooth(-s / BEND));
    x[OFF] = 0; y[OFF] = -SPINE; a[OFF] = 0;
    for (let i = OFF + 1; i < N; i++) { const t = ang(i - OFF); a[i] = t; x[i] = x[i - 1] + Math.cos(t); y[i] = y[i - 1] + Math.sin(t); }
    for (let i = OFF - 1; i >= 0; i--) { const t = ang(i - OFF); a[i] = t; x[i] = x[i + 1] - Math.cos(t); y[i] = y[i + 1] - Math.sin(t); }
    return (ventPaths[key] = { x, y, a, OFF, N });
  }
  /** Slide his anchor along the surface he's on, in the direction he faces. */
  function moveAlong(px) {
    if (b.climb) { b.s += b.climb.d * px; placeOnPerim(); } else b.fx += b.facing * px;
  }

  // Drool and dust, in screen space (so they hang and fall where they were, not with him): strings of drool
  // stretching from his jaw until a drop lets go, droplets flung when he hisses, splats where they land, grit
  // shaken loose from a rattling vent cover.
  const xParts = [];
  /** His jaw tip on screen, or null when he's bent round a corner or half down a vent. */
  function xMouth() {
    if (!xCur || b.vent || (b.climb && !b.flat)) return null;
    return xScreen(...cellLocal(xCur.mouth));
  }
  /** A string of drool starting to hang off his jaw (hang), or a few droplets flung off it. */
  function xDrool(hang) {
    const m = xMouth();
    if (!m) return;
    if (hang) xParts.push({ k: 'string', x: m[0], y: m[1], len: 0, max: rand(10, 34), grow: rand(5, 14), life: 0 });
    else for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) xParts.push({ k: 'drop', x: m[0], y: m[1], vx: rand(-40, 40) + b.facing * rand(10, 50), vy: rand(-90, 10), life: 0 });
  }
  /** Grit off a rattling vent cover. */
  function xDust() {
    const s = xScreen(-34 + rand(-18, 18), -2);
    xParts.push({ k: 'dust', x: s[0], y: s[1], vx: rand(-20, 20), vy: b.surf === 'ceil' ? rand(0, 40) : rand(-50, -10), life: 0, max: rand(0.6, 1.2) });
  }
  function xDrip(dt, W) {
    const st = b.state;
    // jaws open: droplets fly; worked up and still: it drools
    if ((st === 'hiss' && b.t > 0.1 && b.t < 1.1) || st === 'alert') { if (Math.random() < dt * 6) xDrool(false); }
    else if ((st === 'still' || st === 'rise' || st === 'look') && !offFloor() && b.agit > 0.5 && Math.random() < dt * 0.15) xDrool(true);
    if (xParts.length > 80) xParts.splice(0, xParts.length - 80);
    const floor = groundY();
    for (let i = xParts.length - 1; i >= 0; i--) {
      const q = xParts[i];
      q.life += dt;
      if (q.k === 'string') { // stretches, then the bead at the end lets go
        q.len += q.grow * dt * (1 + q.len / 12);
        if (q.len >= q.max) { xParts.push({ k: 'drop', x: q.x, y: q.y + q.len, vx: 0, vy: 30, life: 0 }); q.k = 'snap'; q.life = 0; }
      } else if (q.k === 'snap') { q.len *= Math.exp(-dt * 9); if (q.life > 0.5) { xParts.splice(i, 1); continue; } }
      else if (q.k === 'drop') {
        q.vy += GRAVITY * 0.6 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
        if (q.y >= floor - 1) { q.k = 'splat'; q.y = floor - 1; q.life = 0; q.w = rand(2, 5); }
        else if (q.y - W.wy > WIN_H + 10 || q.life > 3) { xParts.splice(i, 1); continue; }
      } else if (q.k === 'splat') { if (q.life > 3.5) { xParts.splice(i, 1); continue; } }
      else if (q.k === 'dust') { q.vy += 160 * dt; q.vx *= 0.97; q.x += q.vx * dt; q.y += q.vy * dt; if (q.life > q.max) { xParts.splice(i, 1); continue; } }
      // draw (window coordinates)
      const x = Math.round(q.x - W.wx), y = Math.round(q.y - W.wy);
      if (q.k === 'string' || q.k === 'snap') {
        ctx.globalAlpha = 0.7; ctx.fillStyle = '#b4c9aa';
        ctx.fillRect(x, y, 1, Math.max(1, Math.round(q.len)));
        if (q.k === 'string') { ctx.globalAlpha = 0.9; ctx.fillStyle = '#d6e8cc'; ctx.fillRect(x - 1, y + Math.round(q.len) - 1, 2, 2 + (q.len > q.max * 0.7 ? 1 : 0)); }
      } else if (q.k === 'drop') { ctx.globalAlpha = 0.85; ctx.fillStyle = '#d6e8cc'; ctx.fillRect(x, y, 2, 2); }
      else if (q.k === 'splat') { ctx.globalAlpha = 0.6 * clamp((3.5 - q.life) / 1.5, 0, 1); ctx.fillStyle = '#9fb894'; ctx.fillRect(x - Math.floor(q.w / 2), y, q.w, 1); }
      else { ctx.globalAlpha = 0.7 * (1 - q.life / q.max); ctx.fillStyle = '#7d858c'; ctx.fillRect(x, y, 1, 1); }
    }
    ctx.globalAlpha = 1;
  }

  /** The sprite for a pose (cached): { canvas, layout, mouth, neck }. */
  function xSprite(pose) {
    const key = JSON.stringify(pose);
    let e = xCache.get(key);
    if (e) { xCache.delete(key); xCache.set(key, e); return e; } // most recently used last
    const g = Xeno.grid(pose), c = document.createElement('canvas');
    c.width = XPW; c.height = XPH;
    const cx = c.getContext('2d');
    for (let y = 0; y < g.length; y++) for (let x = 0; x < g[y].length; x++) {
      if (!g[y][x]) continue;
      cx.fillStyle = g[y][x];
      cx.fillRect(x * XSC, y * XSC, XSC, XSC);
    }
    e = { canvas: c, layout: g.layout, mouth: g.mouth, neck: g.neck };
    xCache.set(key, e);
    if (xCache.size > 160) xCache.delete(xCache.keys().next().value);
    return e;
  }

  /**
   * How long to blend from one body shape into another. Slow into a pose, snapping out of one: he settles and rises
   * slowly, but hissing, pouncing, being grabbed or dropping on you happen at once.
   */
  function blendTime(from, to, st) {
    if (st === 'hiss' || st === 'alert' || st === 'pet' || st === 'held' || (st === 'fall' && b.ambushDrop) || (st === 'stalk' && b.pounce)) return 0.07;
    if (to === 'dangle') return 0.06;
    if (from === 'sleep') return 0.55;
    if (to === 'sleep') return 1.1;
    if (to === 'rest') return 0.7;
    if (to === 'stand') return 0.5;
    if (from === 'stand' || from === 'rear') return 0.35;
    if (to === 'crouch') return st === 'freeze' ? 0.12 : 0.45;
    if ((from === 'prowl' && to === 'gallop') || (from === 'gallop' && to === 'prowl')) return 0.14;
    return 0.22;
  }
  const easeOut = (u) => 1 - (1 - u) * (1 - u);

  /** Draw him onto the full-window canvas, rotated onto his surface; in a vent he crawls head-first down the hole. */
  function drawXeno(base) {
    if (lifeBusy()) return drawLife();
    const pose = xenoPose(base);
    const dt = clamp(now - headAt, 0, 0.1);
    headAt = now;
    // the head eases to where the state wants it (or snaps, on a tick), in steps fine enough not to show
    const tau = pose.snap ? 0.03 : 0.16;
    b.headP += ((pose.pitch || 0) - b.headP) * (1 - Math.exp(-dt / tau));
    if (Math.abs(b.headP) > 0.001 || pose.pitch) pose.pitch = Math.round(b.headP * 25) / 25;
    delete pose.snap;
    if (pose.tailAimWant != null) b.tailA += (clamp(pose.tailAimWant, -0.35, 2.7) - b.tailA) * (1 - Math.exp(-dt / 0.5));
    delete pose.tailAimWant;
    // a new body shape blends in from the one on screen (even if that was itself mid-blend)
    const shape = `${pose.mode}|${pose.tail || ''}|${pose.laptop ? 1 : 0}|${pose.size || 1}`;
    if (shape !== xShape) {
      if (xCur && xShape) { xFrom = xCur.layout; xBlend0 = now; xBlendDur = blendTime(xPrevMode, pose.mode, b.state); }
      xShape = shape; xPrevMode = pose.mode;
    }
    if (xFrom) {
      const u = (now - xBlend0) / xBlendDur;
      if (u >= 1) xFrom = null;
      else { pose.from = xFrom; pose.u = Math.round((xBlendDur < 0.15 ? easeOut(u) : smooth(u)) * 12) / 12; }
    }
    xCur = xSprite(pose);
    const xenoSprite = xCur.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const W = xPlace();
    if (husk) drawHusk(W.wx, W.wy); // the skin he just shed
    xDrip(dt, W);
    if (b.state === 'invent') { finishSurf(); return; } // somewhere in the ducts
    if (b.climb && !b.vent) { drawBent(W, xenoSprite); finishSurf(); return; }
    ctx.save();
    ctx.translate(W.ax, W.ay);
    if (b.state === 'molt') ctx.translate(Math.round(Math.sin(now * 55)), 0);
    ctx.rotate(SURF_ROT[b.surf]);
    if (b.facing < 0) ctx.scale(-1, 1);
    // now: his feet at (0, 0), body toward -y, facing +x. Off the surface (y > 0) is off the canvas, so it's hidden.
    if (b.vent > 0) {
      const P = ventPath(b.ventIn), shift = b.ventShift;
      for (let c = 0; c < XPW; c += STRIP) {
        const s = Math.round(c - XPW / 2 + STRIP / 2 + b.ventDist), i = clamp(s + P.OFF, 0, P.N - 1);
        const sx = Math.max(0, c - 1), sw = Math.min(XPW - sx, STRIP + 2); // a little overlap so the bend shows no seams
        ctx.save();
        ctx.translate(P.x[i] - shift, P.y[i]);
        ctx.rotate(P.a[i]);
        ctx.drawImage(xenoSprite, sx, 0, sw, XPH, sx - c - STRIP / 2, -(XPH - SPINE), sw, XPH);
        ctx.restore();
      }
      // the hole (ahead of him going in, behind him coming out), and its grille cover slid aside
      const HOLE_X = (b.ventIn ? 34 : -34) - shift;
      ctx.globalAlpha = b.vent;
      const open = smooth(b.ventOpen);
      const jig = b.state === 'ventrattle' && b.ventOpen === 0 ? Math.round(Math.sin(now * 70)) : 0; // the cover shuddering
      ctx.fillStyle = '#05070a';
      ctx.fillRect(HOLE_X - HOLE_W / 2, -3, HOLE_W, 3);
      ctx.fillStyle = '#3d4651';
      ctx.fillRect(HOLE_X - HOLE_W / 2 - 2, -2, 2, 2);
      ctx.fillRect(HOLE_X + HOLE_W / 2, -2, 2, 2);
      const cx = HOLE_X - HOLE_W / 2 + open * (HOLE_W + 4) + jig;
      ctx.fillStyle = '#3d4651';
      ctx.fillRect(cx, -4 - (jig > 0 ? 1 : 0), HOLE_W, 4);
      for (let x = cx + 2; x < cx + HOLE_W - 2; x += 4) {
        ctx.fillStyle = '#0b0e12'; ctx.fillRect(x, -3, 2, 2);
        ctx.fillStyle = '#66727f'; ctx.fillRect(x + 2, -3, 1, 1);
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.drawImage(xenoSprite, -XPW / 2, -XPH);
    }
    ctx.restore();
    finishSurf();
  }
  const SURF_ROT = { floor: 0, left: Math.PI / 2, ceil: Math.PI, right: -Math.PI / 2 };
  /**
   * Crawling round the edge: drawn in 2 px strips (like the vent crawl), each one placed on the loop at its own
   * point along his spine and turned to match, so round a corner his body bends through it a bit at a time.
   */
  function drawBent(W, xenoSprite) {
    const c = b.climb;
    for (let col = 0; col < XPW; col += STRIP) {
      const u = col - XPW / 2 + STRIP / 2, at = perimAt(c.wa, b.s + c.d * u); // head first (sprite +x) along d
      const sx = Math.max(0, col - 1), sw = Math.min(XPW - sx, STRIP + 2);
      ctx.save();
      ctx.translate(Math.round(at.x + Math.sin(at.rot) * SPINE - W.wx), Math.round(at.y - Math.cos(at.rot) * SPINE - W.wy));
      ctx.rotate(at.rot);
      if (b.facing < 0) ctx.scale(-1, 1);
      ctx.drawImage(xenoSprite, sx, 0, sw, XPH, sx - col - STRIP / 2, -(XPH - SPINE), sw, XPH);
      ctx.restore();
    }
  }
  function finishSurf() {
    const cls = 'xs-' + b.surf;
    if (!document.body.classList.contains(cls)) {
      document.body.classList.remove('xs-floor', 'xs-ceil', 'xs-left', 'xs-right');
      document.body.classList.add(cls);
    }
  }

  /** Xeno uses the whole window as his canvas (so he can be drawn on walls); the others a 110×70 strip. */
  function applyLayout() {
    const x = xenoOn();
    document.body.classList.toggle('wick', settings.character === 'wick');
    document.body.classList.toggle('xeno', x);
    const w = x ? WIN_W : GW * SCALE, h = x ? WIN_H : GH * SCALE;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    xCache.clear(); xFrom = null; xCur = null; xParts.length = 0;
    curFrame = null;
  }

  // ---------------------------------------------------------------- speech
  /** force: show it even for Xeno (who otherwise only shows bubbles that tell you something). */
  function say(text, secs, cls = '', force = false) {
    if (xenoOn() && !force && !XENO_INFO.test(text)) return;
    bubbleText = text;
    bubbleEl.textContent = text;
    bubbleEl.className = 'show ' + cls;
    bubbleUntil = now + secs;
  }
  function hush() {
    bubbleEl.className = '';
    bubbleUntil = 0;
    bubbleText = '';
  }

  // ---------------------------------------------------------------- states
  function setState(name, dur = Infinity) {
    if (lifeBusy() && !LIFE_STATES.has(name)) return; // an egg (or a clinger, or a larva) doesn't do tricks
    if (offFloor() && !SURF_OK.has(name)) { name = dropOff(); dur = Infinity; } // can't do that on a wall: let go first
    b.state = name;
    b.t = 0;
    b.dur = dur;
    if (name !== 'walk' && name !== 'peek') b.trip = null; // anything else interrupts a trip
    if (name !== 'pet' && name !== 'cheer' && name !== 'remind') b.hop = 0;
  }

  // ---------------------------------------------------------------- monitor hopping
  /** Walk to the edge shared with a neighbouring monitor; 'peek' and 'leap' take it from there. */
  function startTrip() {
    const options = neighbours();
    if (!options.length || airborne() || asleep()) return false;
    const n = pick(options);
    const wa = currentWa();
    let edgeX = n.dir > 0 ? wa.x + wa.width - EDGE : wa.x + EDGE; // right up to the seam, but fully on this screen
    if (settings.character === 'kami') {
      // Kami flies, so it launches from well back from the edge to get a proper flight going
      const launch = clamp(edgeX - n.dir * rand(220, 340), ...walkBounds());
      edgeX = (launch - b.fx) * n.dir > 0 ? launch : b.fx; // already past the launch point: go from here
    }
    b.targetX = edgeX;
    b.facing = n.dir;
    setState('walk', Math.abs(edgeX - b.fx) / WALK_SPEED + 2);
    b.trip = { dir: n.dir, destId: n.d.id };
    return true;
  }

  /** Right-click → "Visit the other screen" for Kami: fold into a plane on the spot and fly there. */
  function flyNow() {
    const options = neighbours();
    if (!options.length || airborne() || asleep()) return false;
    const n = pick(options);
    startGlide({ dir: n.dir, destId: n.d.id });
    return true;
  }

  /** Kami's flight: fold into a plane, then glide (climb, level off, descend) to a spot well into the next screen. */
  function startGlide(trip) {
    const dest = displays.find((d) => d.id === trip.destId);
    if (!dest) return chooseNext();
    const seam = trip.dir > 0 ? dest.wa.x : dest.wa.x + dest.wa.width;
    const x1 = clamp(seam + trip.dir * rand(160, 320), dest.wa.x + EDGE, dest.wa.x + dest.wa.width - EDGE);
    const y1 = dest.wa.y + dest.wa.height;
    const y0 = groundY();
    if (b.homeId == null) b.homeId = displayAt(b.fx, b.fy).id; // so arriving counts as a new screen even right after start-up
    const dist = Math.abs(x1 - b.fx);
    // longer flights climb higher, so a cross-screen trip from the menu still looks like a flight, not a skim
    b.glide = { x0: b.fx, y0, x1, y1, T: clamp(dist / 320, 1.2, 3.2), h: Math.min(260, 70 + dist * 0.13) + Math.max(0, y0 - y1) };
    b.facing = trip.dir;
    hush();
    setState('planefold', 0.5);
  }

  /** Jump in an arc from the edge of this monitor onto the ground of the next one. */
  function leap(trip) {
    if (settings.character === 'kami') return startGlide(trip);
    if (b.homeId == null) b.homeId = displayAt(b.fx, b.fy).id;
    const dest = displays.find((d) => d.id === trip.destId);
    if (!dest) return chooseNext();
    const seam = trip.dir > 0 ? dest.wa.x : dest.wa.x + dest.wa.width;
    const destX = clamp(seam + trip.dir * rand(90, 200), dest.wa.x + EDGE, dest.wa.x + dest.wa.width - EDGE);
    const destY = dest.wa.y + dest.wa.height;
    const rise = 70 + Math.max(0, b.fy - destY); // always clear the higher of the two grounds
    const vy0 = -Math.sqrt(2 * GRAVITY * rise);
    const dy = destY - b.fy;
    const flight = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * GRAVITY * dy)) / GRAVITY;
    b.vx = (destX - b.fx) / flight;
    b.vy = vy0;
    say(settings.character === 'wick' ? pick(['fwip!', 'zoom!', 'whoosh!'])
      : settings.character === 'kami' ? pick(['✈ wheee!', 'fly time!', 'whoosh!']) : 'wheee!', 1.1);
    setState('leap');
  }

  /** Landed somewhere: if it's a different monitor from last time, look around and comment. */
  function arrived() {
    const id = displayAt(b.fx, b.fy).id;
    const moved = b.homeId != null && id !== b.homeId;
    b.homeId = id;
    if (!moved) return false;
    if (!xenoOn()) say(pick(['ooh, new screen!', 'where am i?', 'hello, other side!', 'nice view!', 'made it!']), 2.4);
    setState('look', 2.6);
    return true;
  }

  function savePosition() {
    if (!desk) return;
    const d = displayAt(b.fx, b.fy);
    const x = Math.round(b.fx);
    if (lastSaved && lastSaved.x === x && lastSaved.displayId === d.id) return;
    lastSaved = { x, displayId: d.id };
    desk.savePos(lastSaved);
  }

  function chooseNext() {
    if (offFloor()) return nextClimbLeg();
    b.climb = null;
    b.sprint = false;
    // dropped straddling a seam or a screen edge? shuffle back in first (even in "stay put")
    const [lo, hi] = walkBounds();
    if (b.fx < lo - 1 || b.fx > hi + 1) {
      b.targetX = clamp(b.fx, lo, hi);
      b.facing = b.targetX > b.fx ? 1 : -1;
      return setState('walk', Math.abs(b.targetX - b.fx) / WALK_SPEED + 2);
    }
    savePosition();
    if (pomo.phase === 'focus') return setState('work'); // sits at his laptop until the session ends
    if (napAllowed() && idleSeconds >= SLEEP_AFTER) return goSleep(false);
    // on a call: sit still and say nothing (your screen might be shared)
    if (inMeeting()) return xenoOn() && !b.life ? startStill(rand(15, 40)) : setState(Math.random() < 0.6 ? 'sit' : 'idle', rand(15, 40));
    // Wick, now and then, just because: vibes
    if (settings.character === 'wick' && maybeExcite('vibes')) return;
    // CA/RE/TKR's CORE is drafting: keep the tracker on it until the draft lands
    if (ct.connected && ct.core === 'working') return setState('track', 20);
    // standing under the ship's computer: mostly on tracker duty
    if (underShip() && Math.random() < 0.6) return startTrack(Math.random() < 0.3);
    // in the Claude app: every few minutes he "thinks along"
    if (claudeMode() && now >= nextChatter) {
      nextChatter = now + rand(150, 300);
      say(pick(['hmm…', 'ooh, good question', 'interesting…', '✻ ✻ ✻', '*takes notes*', 'i knew that one!']), 3);
      return setState('think', 5);
    }
    const xa = b.agit;
    // Xeno mostly keeps dead still and watches, and hisses more the more you've wound him up
    const options = xenoOn() ? [['still', 24 - xa * 10], ['idle', 8], ['look', 3], ['sit', 7 * (1 - xa)], ['stretch', 1.5], ['wave', 1 + xa * 8]]
      : [['idle', 25], ['look', 14], ['sit', 14], ['stretch', 6], ['wave', 3]];
    const mailMode = settings.reactToApps && activity.kind === 'mail';
    const shipMode = caretakerFront() || underShip();
    if (!settings.stayPut) options.push(['walk', claudeMode() || mailMode || shipMode ? 15 : xenoOn() ? 28 : 38]); // settles down in Claude / Outlook / CA/RE/TKR
    if (!settings.stayPut && neighbours().length && !mailMode && !shipMode && !(xenoOn() && (now - lastVent < 60 || b.life))) options.push(['travel', 4]);
    if (shipMode) options.push(['track', 45]); // motion tracker out while the ship's computer is up
    if (ccWorking.size) options.push(['help', 30]);                       // typing along while Claude Code works
    else if (settings.reactToApps && activity.kind === 'code') options.push(['help', 6]);
    if (claudeMode()) options.push(['think', 10]);
    if (mailMode) options.push(['coffee', 70]); // keeps going back to his mug
    if (settings.character === 'kami' && !inMeeting()) options.push(['fold', 6]); // practises a fold now and then
    if (xenoOn() && !b.life) { // crawls the walls, hunts your cursor, uses the vents
      const hunt = !inMeeting() && ptr && now - ptr.t < 1.5 && displayAt(ptr.x, ptr.y) === displayAt(b.fx, b.fy);
      if (!settings.stayPut && !inMeeting()) options.push(['climb', 8]);
      if (!settings.stayPut && !inMeeting() && now - lastVent > 60) options.push(['vent', 4]);
      if (hunt) {
        options.push(['stalk', 10 + xa * 14]);
        if (!settings.stayPut) options.push(['ambush', 4 + xa * 4]);
        if (xa > 0.55 && !settings.stayPut) options.push(['charge', xa * 12]);
      }
      options.push(['tail', 2.5], ['rise', 5]);
    } else if (xenoOn()) options.push(['tail', 6], ['rise', 8], ['still', 8]); // a youngster: floor only for now
    let r = Math.random() * options.reduce((s, o) => s + o[1], 0);
    let choice = options[0][0];
    for (const [name, w] of options) { if ((r -= w) < 0) { choice = name; break; } }

    switch (choice) {
      case 'travel': {
        if (xenoOn()) { const n = pick(neighbours()); if (n && startVent(n.d.id, rand(6, 25))) return; return startStill(); }
        if (startTrip()) return; return setState('idle', rand(3, 8));
      }
      case 'climb': if (startClimb()) return; return setState('idle', rand(3, 8));
      case 'vent': if (startVent(null)) return; return setState('idle', rand(3, 8));
      case 'stalk': if (startStalk()) return; return setState('look', 2.6);
      case 'still': return startStill();
      case 'ambush': if (startAmbush()) return; return startStill();
      case 'charge': if (startCharge()) return; return startStill();
      case 'tail': return setState('tailtrick', 3.4);
      case 'rise': return setState('rise', rand(3, 7));
      case 'fold': if (startFold()) return; return setState('idle', rand(3, 8));
      case 'walk': {
        const [lo, hi] = walkBounds();
        let target = rand(lo, hi);
        if (Math.abs(target - b.fx) < 80) target = clamp(b.fx + (Math.random() < 0.5 ? -1 : 1) * rand(80, 260), lo, hi);
        if (Math.abs(target - b.fx) < 20) return setState('idle', rand(2, 5));
        b.targetX = target;
        b.facing = target > b.fx ? 1 : -1;
        if (xenoOn()) {
          b.sprint = Math.abs(target - b.fx) > 260 && Math.random() < 0.3;
          if (!b.sprint && Math.abs(target - b.fx) > 300) b.targetX = target = b.fx + b.facing * rand(120, 300); // prowls are short
          return setState('walk', Math.abs(target - b.fx) / (b.sprint ? SPRINT_SPEED * 0.6 : PROWL_SPEED) + 3);
        }
        return setState('walk', Math.abs(target - b.fx) / WALK_SPEED + 2);
      }
      case 'look': return setState('look', 2.6);
      case 'sit': return setState('sit', rand(10, 30));
      case 'stretch': return setState('stretch', 2.4);
      case 'help': return setState('help', rand(12, 30));
      case 'think': return setState('think', rand(4, 8));
      case 'coffee': if (xenoOn()) return setState('sit', rand(15, 30)); b.cup = 'mug'; return setState('sip', rand(15, 30));
      case 'track':
        if (Math.random() < 0.35) say(signalsLine(), 2.6);
        return setState('track', rand(10, 20));
      case 'wave':
        if (xenoOn()) { if (startHiss(false)) return; return setState('idle', rand(3, 8)); }
        say(['hi!', 'hey :)', 'o/'][Math.floor(Math.random() * 3)], 2.2); return setState('wave', 2.2);
      default: return setState('idle', rand(3, 8));
    }
  }

  function goSleep(forced) {
    if (airborne() || lifeBusy()) return;
    forcedNap = forced;
    sleptAt = now;
    stats.naps++;
    b.hop = 0;
    hush();
    setState('sleep');
    if (desk) desk.setSleeping(true);
  }

  function wake() {
    if (!asleep()) return;
    const away = now - sleptAt > 600;
    // kaeru = frog, and also "to return": Kami says okaeri ("welcome back") when you come back
    b.greeting = settings.character === 'kami' ? (away ? 'okaeri! 🐸' : 'kero!') : xenoOn() ? (away ? '…you came back.' : 'hss.') : away ? 'welcome back!' : 'hi!';
    forcedNap = false;
    say('!', 0.9);
    setState('waking', 0.9);
    if (desk) desk.setSleeping(false);
  }

  function pet() {
    if (pomo.phase === 'awaiting' && desk) return desk.pomo('start'); // break's over: click = next focus
    if (asleep()) return wake();
    if (alertUp) return alertDone(); // a reminder / alert was waiting for you: clicking him says you've seen it
    if (xenoOn() && offFloor()) { winding(0.2); return startHiss(true); } // poking him on the wall: hiss
    if (airborne() || b.state === 'waking') return;
    if (ccAlert) { ccAlert = null; say('go check on claude! ✻', 2); return setState('pet', 1.3); }
    if (nudge) return nudgeDone();
    stats.pets++;
    petCount = now - lastPetAt < 1.5 ? petCount + 1 : 1;
    lastPetAt = now;
    if (xenoOn()) { // he doesn't like it: an inner-jaw snap at your finger, and keep it up and he hisses
      winding(0.22);
      if (b.agit > 0.7 || petCount >= 3) { startHiss(true); return; }
      xs.chitter();
    } else if (petCount >= 4) say('hehe!', 1.3);
    else say('♥', 1.3, 'heart');
    setState('pet', xenoOn() ? 1 : 1.3);
  }

  function update(dt) {
    b.t += dt;
    if (!airborne()) b.fy = groundY();
    if (xenoOn() && !lifeBusy()) { tickMood(dt); tickTail(dt); xAmbient(dt); }
    if (b.state === 'patrol') b.gait += (WALK_SPEED * 1.3 * dt) / PROWL_STRIDE;

    switch (b.state) {
      case 'walk': {
        const dir = Math.sign(b.targetX - b.fx);
        if (xenoOn()) { // a slow, smooth prowl, or a burst of speed that eases off as he arrives
          const top = b.sprint ? SPRINT_SPEED : PROWL_SPEED;
          const v = top * Math.min(1, 0.3 + b.t / (b.sprint ? 0.35 : 0.6)) * (b.sprint ? clamp(Math.abs(b.targetX - b.fx) / 90, 0.15, 1) : 1);
          if (!b.sprint && xHesitate(dt)) break; // a foot held in the air, the head snapping round… then on
          b.fx += dir * v * dt;
          b.gait += (v * dt) / (b.sprint ? SPRINT_STRIDE : PROWL_STRIDE);
        } else b.fx += dir * WALK_SPEED * dt;
        if (Math.sign(b.targetX - b.fx) !== dir || b.t >= b.dur) {
          if (xenoOn() && !b.trip && Math.sign(b.targetX - b.fx) === dir) { // ran out of time (hesitating): stop where he is
            b.fx = clamp(b.fx, ...walkBounds()); b.sprint = false; setState('idle', rand(1.5, 4)); break;
          }
          if (b.trip) {
            b.fx = b.targetX;
            say('?', 1.2);
            setState('peek', 2.0); // keeps b.trip
          } else {
            b.fx = clamp(b.targetX, ...walkBounds());
            if (xenoOn() && b.sprint) { b.sprint = false; b.tickNext = now; setState('freeze', rand(1.2, 2.6)); } // skids into a low crouch
            else if (xenoOn() && Math.random() < 0.55) startStill(rand(2.5, 7));
            else setState('idle', rand(1.5, 4));
          }
        }
        break;
      }
      case 'climb': { // Xeno crawling round the edge of the screen
        const c = b.climb;
        if (!c) { setState(dropOff()); break; }
        const top = c.fast ? SCURRY_SPEED : CLIMB_SPEED;
        const v = top * Math.min(1, 0.25 + b.t / 0.3) * (c.fast ? clamp(c.left / 80, 0.3, 1) : 1); // burst off, ease to a stop
        if (!c.fast && b.flat && xHesitate(dt)) break;
        b.s += c.d * v * dt;
        c.left -= v * dt;
        b.gait += (v * dt) / (c.fast ? SPRINT_STRIDE : PROWL_STRIDE);
        placeOnPerim();
        if (offFloor()) c.wasUp = true;
        else if (c.wasUp) { // back on the floor
          b.climb = null;
          b.fx = clamp(b.fx, ...walkBounds());
          setState('idle', rand(2, 4));
          break;
        }
        if (c.left <= 0) {
          if (!b.flat) c.left = 1; // never stop half round a corner: carry on till he's straight
          else if (c.ambush && b.surf === 'ceil') { c.ambush = false; b.tickNext = now; setState('lurk', rand(18, 45)); }
          else if (offFloor()) { b.tickNext = now; setState('cling', rand(1.2, 3.5)); }
          else { b.climb = null; setState('idle', rand(2, 5)); }
        }
        break;
      }
      case 'stalk': { // creep after the cursor, but only while it isn't coming his way; too close and he hisses
        const fresh = ptr && now - ptr.t < 1.5;
        if (!fresh || displayAt(ptr.x, ptr.y) !== displayAt(b.fx, b.fy)) { b.stalkMove = false; startStill(rand(2, 4)); break; }
        const dx = ptr.x - b.fx, sp = Math.hypot(ptrVel.x, ptrVel.y);
        b.facing = dx > 0 ? 1 : -1;
        b.stalkMove = false;
        // you're "looking": the cursor heading toward him, or darting about nearby. He stops dead mid-step until it settles.
        const watched = ptrVel.x * -Math.sign(dx) > 50 || (sp > 260 && Math.abs(dx) < 450);
        if (!b.pounce && watched) b.stalkFrozen = Math.max(b.stalkFrozen || 0, rand(0.5, 1.1));
        if (b.stalkFrozen > 0) b.stalkFrozen -= dt;
        // the cursor sitting still nearby is an invitation
        b.ptrStill = sp < 25 ? (b.ptrStill || 0) + dt : 0;
        if (!b.pounce && b.t > 2 && b.ptrStill > 1.1 && Math.abs(dx) < 360 && Math.random() < dt * (0.5 + b.agit * 1.2)) b.pounce = true; // and... go
        if (b.t > 0.9 && Math.abs(dx) > (b.pounce ? 90 : 120) && (b.pounce || !(b.stalkFrozen > 0))) {
          const v = b.pounce ? POUNCE_SPEED : STALK_SPEED * (Math.abs(dx) > 450 ? 2.5 : 1) * (1 + b.agit);
          const [lo, hi] = walkBounds();
          const nx = clamp(b.fx + Math.sign(dx) * v * dt, lo, hi);
          b.stalkMove = nx !== b.fx;
          b.gait += Math.abs(nx - b.fx) / (b.pounce ? SPRINT_STRIDE : 22);
          b.fx = nx;
        } else if (b.pounce && b.t > 0.9) { b.pounce = false; b.stalkMove = false; winding(0.1); startHiss(true); break; }
        if (b.t > 0.9 && Math.hypot(ptr.x - b.fx, ptr.y - (b.fy - 30)) < 95) { b.stalkMove = false; b.pounce = false; startHiss(true); break; }
        if (b.t >= b.dur && !b.pounce) { b.stalkMove = false; chooseNext(); }
        break;
      }
      case 'still': case 'freeze': case 'cling': // watching; drool gathering
        if (offFloor() && Math.random() < dt * 0.18) xDrool(true);
        if (b.t >= b.dur) chooseNext();
        break;
      case 'lurk': { // up on the ceiling over the cursor, waiting for it to pass underneath
        const fresh = ptr && now - ptr.t < 1.5 && displayAt(ptr.x, ptr.y) === displayAt(b.fx, b.fy);
        if (Math.random() < dt * 0.3) xDrool(true);
        if (!fresh) { if (b.t > 5 || b.t >= b.dur) nextClimbLeg(); break; }
        const dx = ptr.x - b.fx, below = ptr.y > b.fy + 50, sp = Math.hypot(ptrVel.x, ptrVel.y);
        if (below && Math.abs(dx) < 46 && b.t > 1.5 && Math.random() < dt * (3 + b.agit * 6)) { // drop on it
          b.ambushDrop = true;
          xs.hiss(false);
          winding(0.2);
          setState(dropOff());
          b.vx = clamp(dx * 2, -120, 120);
          break;
        }
        // drift along the ceiling to keep over it, but freeze while it's moving
        if (Math.abs(dx) > 70 && sp < 160 && b.climb) {
          const q = perim(b.climb.wa), M = XPW / 2 + 6, d = Math.sign(dx);
          const s = clamp(b.s + d * STALK_SPEED * 1.6 * dt, q.sCeil + M, q.sCeil + q.fw - M);
          if (s !== b.s) { b.climb.d = d; b.s = s; placeOnPerim(); b.gait += (STALK_SPEED * 1.6 * dt) / 22; b.lurkMove = true; } else b.lurkMove = false;
        } else b.lurkMove = false;
        if (b.t >= b.dur) nextClimbLeg();
        break;
      }
      case 'edgepeek': { // just his head round the side of the screen
        const pk = b.peek;
        if (!pk) { chooseNext(); break; }
        if (pk.phase === 'in') { // ease in, low and slow
          const nx = b.fx - pk.side * 24 * dt;
          b.gait += (24 * dt) / 22;
          b.fx = pk.side < 0 ? Math.min(nx, pk.in) : Math.max(nx, pk.in);
          if (b.fx === pk.in) { pk.phase = 'watch'; b.tickNext = now; }
        } else if (pk.phase === 'watch') {
          if (b.t >= b.dur) pk.phase = Math.random() < 0.5 + b.agit * 0.3 ? 'come' : 'back';
        } else if (pk.phase === 'back') { // pulls back out of sight, quick, and he's in the ducts again
          b.fx += pk.side * 160 * dt;
          b.gait += (160 * dt) / SPRINT_STRIDE;
          if ((b.fx - pk.out) * pk.side >= 0) { b.peek = null; b.ventFrom = b.fx; b.clankAt = now + rand(1, 3); b.ventAway = 0; setState('invent', rand(12, 40)); }
        } else { // comes on in, prowling
          const [lo, hi] = walkBounds();
          b.peek = null;
          b.targetX = pk.side < 0 ? clamp(pk.edge + rand(160, 420), lo, hi) : clamp(pk.edge - rand(160, 420), lo, hi);
          b.facing = -pk.side; b.sprint = false;
          setState('walk', Math.abs(b.targetX - b.fx) / PROWL_SPEED + 8);
        }
        break;
      }
      case 'ventin': // the cover slides off the hole ahead of him, he noses over the edge and crawls down it
        b.ventIn = true;
        b.vent = Math.min(1, b.t / 0.25);
        b.ventOpen = clamp((b.t - 0.15) / 0.45, 0, 1);
        if (b.t > 0.55) { // a short pause at the edge, then a steady crawl down (easing into it)
          const v = VENT_SPEED * smooth((b.t - 0.55) / 0.5) * dt;
          b.ventDist += v;
          b.gait += v / PROWL_STRIDE;
        }
        if (b.ventDist >= VENT_DIVE) { // gone: somewhere in the ducts now
          b.vent = 0; b.ventDist = 0;
          b.ventFrom = b.fx;
          b.clankAt = now + rand(1.2, 3);
          setState('invent', Math.max(1.8, b.ventAway || 0));
        }
        break;
      case 'invent': { // out of sight: knocking about in the ducts, the sound wandering toward where he'll come out
        if (now >= b.clankAt) {
          const dest = displays.find((d) => d.id === b.ventTo) || displayAt(b.fx, b.fy);
          const u = clamp(b.t / b.dur, 0, 1), x = b.ventFrom + (dest.wa.x + dest.wa.width / 2 - b.ventFrom) * u + rand(-300, 300);
          const quiet = Math.random() < 0.4;
          xs.clank(x, quiet ? 0.4 : rand(0.7, 1.1));
          if (!quiet && Math.random() < 0.35) setTimeout(() => xs.clank(x + rand(-40, 40), 0.5), rand(140, 320)); // a scrabble
          b.clankAt = now + rand(2.5, 9);
        }
        if (b.t >= b.dur) {
          if (ventArrive(b.dur > 6)) break; // peeking in round the edge of the screen instead
          // a vent somewhere rattles... and then he comes out of it
          b.vent = 1; b.ventIn = false; b.ventDist = -VENT_DIVE; b.ventShift = 0; b.ventOpen = 0;
          b.rattleAt = now;
          setState('ventrattle', b.dur > 6 ? rand(1.4, 2.4) : 0.5);
        }
        break;
      }
      case 'ventrattle': // the cover shudders (and dust shakes loose), then slides aside
        b.vent = 1;
        b.ventOpen = smooth((b.t - (b.dur - 0.35)) / 0.35);
        if (now >= b.rattleAt && b.t < b.dur - 0.35) { xs.clank(b.fx, rand(0.35, 0.6), true); b.rattleAt = now + rand(0.07, 0.2); }
        if (Math.random() < dt * 14 && b.t < b.dur - 0.3) xDust();
        if (b.t >= b.dur) { b.ventOpen = 1; setState('ventout', 99); }
        break;
      case 'ventout': // up out of a hole somewhere else, nose first, levelling off; the cover slides back
        b.ventIn = false;
        if (b.ventDist < VENT_WALKOFF) { // crawl up and out, easing to a stop once he's clear of the hole
          const v = VENT_SPEED * (0.25 + 0.75 * clamp((VENT_WALKOFF - b.ventDist) / 40, 0, 1)) * dt;
          b.ventDist = Math.min(VENT_WALKOFF, b.ventDist + v);
          b.gait += v / PROWL_STRIDE;
          const shift = Math.max(0, b.ventDist); // past his resting spot: the window follows him
          moveAlong(shift - b.ventShift);
          b.ventShift = shift;
          b.ventDone = b.t;
        }
        const after = b.ventDist >= VENT_WALKOFF ? b.t - b.ventDone : 0; // then the cover slides back and the hole fades
        b.ventOpen = 1 - clamp(after / 0.4, 0, 1);
        b.vent = after > 0.35 ? Math.max(0, 1 - (after - 0.35) / 0.25) : 1;
        if (after >= 0.6) {
          b.vent = 0; b.ventDist = 0; b.ventShift = 0;
          if (offFloor()) setState('cling', rand(1, 2.5));
          else if (!arrived()) chooseNext();
        }
        break;
      case 'egg': { // waiting for the cursor: come close and stay a moment, and it opens
        const near = ptr && now - ptr.t < 1 && Math.hypot(ptr.x - b.fx, ptr.y - (b.fy - 32)) < EGG_NEAR;
        b.eggStir = near ? b.eggStir + dt : Math.max(0, b.eggStir - dt * 2);
        if (b.eggStir >= EGG_STIR) hatch();
        break;
      }
      case 'hatch': // the petals peel back... and it jumps
        if (b.t >= b.dur) {
          b.life = 'hug'; b.hugLeft = hugSecs();
          if (desk && desk.hugStart) desk.hugStart({ x: b.fx, y: b.fy - EGG_MOUTH });
          setState('eggshell', 9);
          reportLife();
        }
        break;
      case 'eggshell': case 'hugging': // riding your cursor (the empty egg fades away meanwhile)
        b.hugLeft -= dt;
        if (now - lastLifeReport > 10) reportLife();
        if (b.hugLeft <= 0) { if (desk && desk.hugMode) desk.hugMode('convulse'); setState('convulse', 2.2); }
        else if (b.state === 'eggshell' && b.t >= b.dur) setState('hugging');
        break;
      case 'convulse': if (b.t >= b.dur) { if (desk && desk.hugMode) desk.hugMode('pop'); setState('popwait', 2); } break;
      case 'popwait': if (b.t >= b.dur) onHugEnded({ x: b.fx, y: b.fy - 120 }); break; // main never answered: burst out here
      case 'lfall': { // the larva (and the dead clinger) drop to the floor
        b.vy += GRAVITY * dt;
        b.fx += b.vx * dt;
        b.fy += b.vy * dt;
        const ground = groundY();
        if (b.fy >= ground) {
          b.fy = ground; b.vx = b.vy = 0;
          b.fx = clamp(b.fx, ...walkBounds());
          if (corpse) { corpse.x = b.fx + corpse.dx; corpse.y = ground; }
          b.life = 'larva';
          hiss(false);
          setState('lscreech', 1.9);
          reportLife();
        }
        break;
      }
      case 'lscreech': if (b.t >= b.dur) { if (corpse) corpse.fade = now; b.larvaRuns = 0; startSlither(); } break;
      case 'lslither': { // off it goes, fast, humps rippling along it
        const [lo, hi] = walkBounds();
        const v = LARVA_SPEED * Math.min(1, 0.3 + b.t / 0.4) * clamp((b.dur - b.t) / 0.5, 0.2, 1);
        const nx = clamp(b.fx + b.facing * v * dt, lo, hi);
        b.gait += Math.abs(nx - b.fx) / 30;
        b.fx = nx;
        if (b.t >= b.dur || nx === lo || nx === hi) {
          b.larvaRuns++;
          if (b.larvaRuns >= 2) setState('molt', 1.5); else setState('lpause', rand(0.9, 1.6));
        }
        break;
      }
      case 'lpause': if (b.t >= b.dur) startSlither(); break;
      case 'molt': if (b.t >= b.dur) finishMolt(); break;
      case 'zoom': { // excited Wick: crouch, then a sparkler flight along the loopy path, then land
        const z = b.zoom;
        if (b.t < ZOOM_CROUCH) { b.fy = groundY(); break; }
        const pos = curveAt(z.pts, Math.min(1, (b.t - ZOOM_CROUCH) / z.T));
        b.vx = (pos.x - z.px) / Math.max(dt, 1e-3); b.vy = (pos.y - z.py) / Math.max(dt, 1e-3);
        z.px = pos.x; z.py = pos.y;
        b.fx = pos.x; b.fy = Math.min(pos.y, groundY());
        if (b.t >= b.dur) {
          b.fy = groundY(); b.vx = b.vy = 0;
          setState('land', 0.6); b.squash = 2;
          say(pick(['hehe ✦', '*happy crackle*', 'phew!', 'again? hehe']), 2);
        }
        break;
      }
      case 'planefold': // Kami folding itself into a plane, then off it goes
        if (b.t >= b.dur) {
          say(pick(['✈ wheee!', 'fly time!', 'whoosh!', 'next stop: over there!']), 1.6);
          setState('glide');
        }
        break;
      case 'glide': { // a paper-plane glide: climb, level off with a little bob, then descend to the landing spot
        const gl = b.glide, u = Math.min(1, b.t / gl.T);
        b.fx = gl.x0 + (gl.x1 - gl.x0) * u;
        b.fy = gl.y0 + (gl.y1 - gl.y0) * u - gl.h * Math.sin(Math.PI * u) - 6 * Math.sin(u * Math.PI * 5) * Math.sin(Math.PI * u);
        const slope = (gl.y1 - gl.y0) - gl.h * Math.PI * Math.cos(Math.PI * u); // dy/du: negative = climbing
        b.pitch = slope < -gl.h * 1.6 ? -1 : slope > gl.h * 1.6 ? 1 : 0; // level through the middle third
        if (u >= 1) { b.fx = gl.x1; b.fy = gl.y1; b.pitch = 0; setState('planeland', 0.8); }
        break;
      }
      case 'planeland': // skid to a stop, refold, frog again
        if (b.t >= b.dur) { const moved = arrived(); if (!moved) chooseNext(); }
        break;
      case 'peek':
        // look over the edge, glance back at you, crouch... go!
        b.squash = b.t > 1.5 ? 1 : 0;
        if (b.t >= b.dur) { const trip = b.trip; b.squash = 0; if (trip) leap(trip); else chooseNext(); }
        break;
      case 'cheer': // two happy hops
        b.hop = b.t < 0.9 ? Math.abs(Math.sin((b.t / 0.45) * Math.PI)) * 16 : 0;
        if (b.t >= b.dur) chooseNext();
        break;
      case 'pet':
        b.hop = b.t < 0.36 ? Math.sin((b.t / 0.36) * Math.PI) * 14 : 0;
        if (b.t >= b.dur) { b.hop = 0; chooseNext(); }
        break;
      case 'remind': { // walk out a little way toward the middle of the screen, then hop, sign up
        if (b.t < REMIND_WALK && b.remindDir) b.fx = clamp(b.fx + b.remindDir * WALK_SPEED * 1.3 * dt, ...walkBounds());
        const ht = b.t - REMIND_WALK;
        b.hop = ht > 0 && ht < 0.7 ? Math.abs(Math.sin((ht / 0.35) * Math.PI)) * 10 : 0;
        if (b.t >= b.dur) { b.hop = 0; chooseNext(); }
        break;
      }
      case 'catch': if (b.t >= b.dur) { b.catching = false; chooseNext(); } break;
      case 'alert': // Claude Code needs you: little urgent hops
        b.hop = b.t < b.dur ? Math.abs(Math.sin(b.t * 7)) * 9 : 0;
        if (b.t >= b.dur) { b.hop = 0; chooseNext(); }
        break;
      case 'track': // motion tracker: ping… ping… (faster while CORE works)
        if (now >= trackBeepAt) { trackBeepAt = now + (ct.core === 'working' ? 0.55 : 1.7); beep(ct.core === 'working' ? 1320 : 990); }
        if (b.t >= b.dur) chooseNext();
        break;
      case 'patrol': {
        const dir = Math.sign(b.targetX - b.fx);
        b.fx += dir * WALK_SPEED * 1.3 * dt;
        if (now >= trackBeepAt) { trackBeepAt = now + 1.2; beep(990); }
        if (Math.sign(b.targetX - b.fx) !== dir || b.t >= b.dur) {
          b.fx = clamp(b.targetX, ...walkBounds());
          say(ct.connected && ct.inbox ? `${plural(ct.inbox, 'signal')} in the inbox…` : 'sector clear ✓', 2.6);
          setState('look', 2.6);
        }
        break;
      }
      case 'scan': // held in the beam, then dropped
        if (b.t >= b.dur) { b.greeting = pick(['that tickled!', 'brr!', 'did i pass?', 'specimen out!']); setState('fall'); }
        break;
      case 'fall':
      case 'leap': {
        b.vy += GRAVITY * dt;
        b.fx += b.vx * dt;
        b.fy += b.vy * dt;
        const minX = Math.min(...displays.map((d) => d.wa.x)) + 30;
        const maxX = Math.max(...displays.map((d) => d.wa.x + d.wa.width)) - 30;
        if (b.fx < minX || b.fx > maxX) { b.fx = clamp(b.fx, minX, maxX); b.vx *= -0.5; }
        const ground = groundY();
        if (b.fy >= ground) {
          const impact = b.vy;
          b.fy = ground;
          b.vx = b.vy = 0;
          setState('land', settings.character === 'wick' ? 0.6 : settings.character === 'kami' ? 0.7 : 0.3);
          // first landing stage right away: this frame renders before 'land' next runs, and a stale 0 shows the
          // finished pose for one frame (Kami flashed back to a frog between the ball and the squash)
          b.squash = settings.character === 'kami' ? 4 : 2;
          if (impact > 1500) say('whoa...', 1.6);
        }
        break;
      }
      case 'burn': // a note from the note window drops into Wick's fire
        if (!b.burnLit && b.t >= BURN_DROP) { b.burnLit = true; crackle(); say('*crackle*', 1.4); }
        if (b.t >= b.dur) {
          say(pick(['gone. 🔥', 'let it go.', 'poof. all gone.', 'feel a bit lighter?', 'ashes to ashes ✦']), 3);
          setState('idle', rand(3, 6));
        }
        break;
      case 'land':
        b.squash = b.t < 0.1 ? 2 : b.t < 0.2 ? 1 : 0;
        if (settings.character === 'wick') b.squash = b.t < 0.15 ? 2 : b.t < 0.45 ? 1 : 0; // a slower reignite
        if (settings.character === 'kami') { // squashed ball, flat sheet, frog rising out of it, frog
          b.squash = b.t < 0.1 ? 4 : b.t < 0.32 ? 3 : b.t < 0.46 ? 2 : b.t < 0.6 ? 1 : 0;
        }
        if (b.t >= b.dur) {
          b.squash = 0;
          if (xenoOn() && !b.life && (b.ambushDrop || b.agit > 0.7)) { b.ambushDrop = false; b.greeting = null; arrived(); startHiss(true); break; } // landed on you / furious at being thrown
          b.ambushDrop = false;
          const moved = arrived();
          if (b.greeting) { say(b.greeting, 2.2); b.greeting = null; setState('wave', 2.2); }
          else if (!moved && underShip()) startTrack(true); // dropped under CA/RE/TKR: tracker out straight away
          else if (!moved) chooseNext();
        }
        break;
      case 'waking':
        if (b.t >= b.dur) { say(b.greeting || 'hi!', 2.2); b.greeting = null; setState('wave', 2.2); }
        break;
      case 'sleep':
      case 'held':
        break;
      default:
        if (b.t >= b.dur) chooseNext();
    }

    // crossing onto another monitor while being carried or thrown
    const overId = displayAt(b.fx, b.fy).id;
    if (b.overId != null && overId !== b.overId && (b.state === 'held' || b.state === 'fall')) {
      say(pick(['wheee!', 'zoom!', 'where are we going?', 'ooh!']), 1.4);
    }
    b.overId = overId;

    // Xeno: leave your cursor on him and he may well hiss at it (or bolt); press within HOVER_GRACE and you've got him
    if (hovering && !wasHovering) { hoverStart = now; hoverReacted = false; }
    if (xenoOn() && hovering && !hoverReacted && now - hoverStart >= HOVER_GRACE && !drag && !asleep() && !lifeBusy()) { hoverReacted = true; xHovered(); }
    wasHovering = hovering;
    // still growing: once it's time, the next calm moment on the floor is a growth spurt
    if ((b.life === 'young1' || b.life === 'young2') && now >= b.lifeUntil && !drag && !offFloor()
      && ['idle', 'look', 'sit', 'rise', 'tailtrick', 'freeze', 'still'].includes(b.state)) setState('molt', 1.5);

    // blinking
    if (now >= nextBlink) { blinkUntil = now + 0.13; nextBlink = now + rand(2, 6); }

    tickReactions();

    // pomodoro: hovering shows the time left; once a break is over he keeps nudging you
    if (hovering && !airborne() && !asleep() && pomo.phase !== 'off') {
      const txt = pomo.phase === 'awaiting' ? 'click me to start!'
        : `${pomo.phase === 'focus' ? 'focus' : pomo.long ? 'long break' : 'break'} ${mmss(pomoLeft())}${pomo.paused ? ' (paused)' : ''}`;
      if (txt !== bubbleText) say(txt, 0.6); else bubbleUntil = now + 0.6;
    }
    if (pomo.phase === 'awaiting' && now - lastNudge > 90 && ['idle', 'look', 'sit'].includes(b.state)) {
      lastNudge = now;
      say('ready when you are!', 4);
      setState('wave', 2.2);
    }

    // speech bubble
    if (asleep()) {
      const z = ['z', 'zZ', 'zZz'][Math.floor(now / 1.1) % 3];
      if (z !== bubbleText) say(z, Infinity, 'zz');
    } else if (bubbleUntil && now > bubbleUntil) {
      hush();
    }
  }

  function currentPose() {
    const p = { legs: 'stand', arms: 'down', eyes: 'open', mouth: null, face: 0, bob: 0, squash: 0 };
    const breathe = Math.floor(now * 1.25) % 2;
    switch (b.state) {
      case 'idle': p.bob = breathe; break;
      case 'look': p.face = b.t < 0.8 ? -1 : b.t < 1.7 ? 1 : 0; break;
      case 'walk': {
        const step = Math.floor(b.t / 0.16) % 2;
        p.legs = step ? 'walkA' : 'walkB';
        p.bob = step;
        p.face = b.facing;
        break;
      }
      case 'sit': p.legs = 'sit'; p.bob = breathe; break;
      case 'stretch': {
        const reaching = b.t < 1.6;
        p.arms = reaching ? 'up' : 'down';
        p.squash = reaching ? -1 : 0;
        if (b.t > 0.3 && b.t < 1.4) { p.mouth = 'o'; p.eyes = 'closed'; }
        break;
      }
      case 'wave': p.arms = Math.floor(b.t / 0.22) % 2 ? 'wave1' : 'wave2'; p.eyes = 'happy'; break;
      case 'pet': p.eyes = 'happy'; p.arms = b.hop > 0 ? 'up' : 'down'; break;
      case 'held': p.legs = 'dangle'; p.arms = 'up'; p.eyes = 'wide'; break;
      case 'fall': p.legs = 'dangle'; p.arms = 'up'; p.eyes = 'wide'; p.mouth = 'o'; break;
      case 'leap': p.legs = 'dangle'; p.arms = 'up'; p.eyes = 'happy'; break;
      case 'peek':
        if (b.t < 0.9) p.face = b.trip ? b.trip.dir : 0;        // look over the edge
        else if (b.t < 1.5) { p.face = 0; p.arms = 'wave1'; }  // glance back at you
        else { p.squash = b.squash; p.eyes = 'happy'; }        // crouch
        break;
      case 'land': p.squash = b.squash; p.eyes = 'blink'; break;
      case 'sleep':
        p.legs = 'sit'; p.arms = 'none'; p.eyes = 'closed'; p.bob = Math.floor(now * 0.5) % 2;
        if (ct.connected) { p.pod = 'closed'; p.podLight = Math.floor(now / 0.8) % 2; } // hypersleep
        break;
      case 'waking':
        p.legs = 'sit'; p.eyes = 'wide';
        if (ct.connected) { p.pod = 'open'; p.podLight = 1; }
        break;
      case 'track': {
        p.tracker = 1 + (Math.floor(now / 0.22) % 3);
        p.blip = ct.inbox > 0 && Math.floor(now / 0.5) % 2 === 0;
        p.arms = 'rest';
        const glance = Math.floor(b.t / 1.8) % 4;   // mostly eyes on the screen, now and then a look around
        p.eyes = glance === 3 ? 'open' : 'down';
        p.face = glance === 3 ? (Math.floor(b.t / 7.2) % 2 ? 1 : -1) : 0;
        break;
      }
      case 'patrol': {
        const step = Math.floor(b.t / 0.14) % 2;
        p.legs = step ? 'walkA' : 'walkB';
        p.bob = step;
        p.face = b.facing;
        p.arms = 'rest';
        p.tracker = 1 + (Math.floor(now / 0.22) % 3);
        p.blip = ct.inbox > 0 && Math.floor(now / 0.5) % 2 === 0;
        break;
      }
      case 'scan': p.legs = 'dangle'; p.arms = 'down'; p.eyes = 'wide'; p.squash = -1; break;
      case 'cheer': p.arms = 'up'; p.eyes = 'happy'; break;
      case 'work': {
        p.legs = 'sit';
        p.laptop = true;
        const typing = !pomo.paused && Math.floor(now / 3) % 4 !== 3; // type ~9 s, look up ~3 s
        p.arms = typing ? (Math.floor(now / 0.14) % 2 ? 'type1' : 'type2') : 'rest';
        p.eyes = typing ? 'down' : 'open';
        break;
      }
      case 'help': { // typing along with you / Claude Code: same laptop, bursts of typing
        p.legs = 'sit';
        p.laptop = true;
        const typing = Math.floor(now / 2.5) % 3 !== 2;
        p.arms = typing ? (Math.floor(now / 0.12) % 2 ? 'type1' : 'type2') : 'rest';
        p.eyes = typing ? 'down' : 'happy';
        break;
      }
      case 'think':
        p.legs = 'sit';
        p.arms = 'chin';
        p.eyes = 'up';
        p.face = Math.floor(b.t / 1.6) % 2 ? 1 : 0;
        break;
      case 'sip': { // coffee or water; a sip every few seconds
        p.legs = 'sit';
        p.cup = b.cup || 'mug';
        const sipping = b.t % 3 > 2.2;
        p.eyes = sipping ? 'closed' : 'open';
        p.bob = sipping ? 0 : breathe;
        p.sipping = sipping;
        if (p.cup === 'mug' && !sipping) p.steam = 1 + (Math.floor(now / 0.7) % 2);
        break;
      }
      case 'nudgeStretch': { // stretch-with-me: reach up, relax, repeat
        const tt = b.t % 2.4;
        const reaching = tt < 1.5;
        p.arms = reaching ? 'up' : 'down';
        p.squash = reaching ? -1 : 0;
        p.eyes = reaching ? 'closed' : 'happy';
        if (reaching && tt > 0.3) p.mouth = 'o';
        break;
      }
      case 'alert':
        p.arms = Math.floor(b.t / 0.15) % 2 ? 'up' : 'wave1';
        p.eyes = 'wide';
        p.mouth = Math.floor(b.t / 0.3) % 2 ? 'o' : null;
        break;
      case 'remind': { // walks out holding up a sign, then waves it at you
        const walking = b.t < REMIND_WALK && b.remindDir;
        if (walking) { const step = Math.floor(b.t / 0.16) % 2; p.legs = step ? 'walkA' : 'walkB'; p.bob = step; p.face = b.remindDir; }
        p.arms = 'up';
        p.sign = 1 + (Math.floor(now / 0.3) % 2);
        p.eyes = walking ? 'open' : 'wide';
        if (!walking && b.hop > 0) p.eyes = 'happy';
        break;
      }
      case 'catch': p.arms = 'up'; p.eyes = 'wide'; p.mouth = 'o'; break; // something's being dragged over him
    }
    if (p.eyes === 'open' && now < blinkUntil) p.eyes = 'blink';
    // the Claude spark: while you're in the Claude app, or while he types along with Claude Code
    const pomoBar = pomo.phase === 'focus' || pomo.phase === 'break';
    if (!pomoBar && !asleep() && !airborne() && (claudeMode() || (b.state === 'help' && ccWorking.size))) {
      p.spark = 1 + (Math.floor(now / 0.5) % 2);
    }
    if (settings.character === 'wick') { // the flame flickers on its own clock and shapes itself by state
      p.st = b.state;
      p.fl = FLICKER[Math.floor(now / 0.17) % FLICKER.length];
      if (b.state === 'leap') { p.vx = b.vx < 0 ? -1 : 1; p.vy = b.vy < 0 ? -1 : 1; }
      if (b.state === 'zoom') { // crouch, then he's the spark (same look as crossing screens)
        if (b.t < ZOOM_CROUCH) { p.st = 'peek'; p.squash = 1; p.eyes = 'happy'; }
        else { p.st = 'leap'; p.vx = b.vx < 0 ? -1 : 1; p.vy = b.vy < 0 ? -1 : 1; }
      }
      if (b.state === 'burn') {
        if (b.t < BURN_DROP) { p.noteY = Math.floor(-3 + (b.t / BURN_DROP) * 7); p.eyes = 'up'; }
        else { p.eyes = 'happy'; }
      }
    }
    if (settings.character === 'kami') { // which origami model to be, and a slow two-beat clock for hops and folds
      p.st = b.state;
      p.k = Math.floor(now / 0.22) % 2;
      if (b.state === 'leap') p.vx = b.vx < 0 ? -1 : 1;
      if (b.state === 'fall') p.rot = Math.floor(now / 0.07) % 4; // tumbling
      if (b.state === 'planefold') { p.ph = b.t < 0.25 ? 'fold' : 'plane'; p.vx = b.facing; }
      if (b.state === 'glide') { p.vx = b.facing; p.pitch = b.pitch || 0; }
      if (b.state === 'planeland') { p.ph = b.t < 0.35 ? 'plane' : b.t < 0.6 ? 'fold' : 'frog'; p.vx = b.facing; }
      if (b.state === 'fold') {
        p.form = b.form;
        p.ph = b.t < 0.35 || b.t > b.dur - 0.35 ? 'fold' : 'show';
        p.vx = b.facing;
      }
    }
    return p;
  }

  // ---------------------------------------------------------------- render
  let curFrame = null, lastWX = null, lastWY = null;
  const barEl = document.getElementById('pomo');
  let lastBar = '';
  function renderBar() {
    const active = pomo.phase === 'focus' || pomo.phase === 'break';
    const frac = active && pomo.duration ? clamp(1 - pomoLeft() / pomo.duration, 0, 1) : 0;
    const cls = active ? `on ${pomo.phase}${pomo.paused ? ' paused' : ''}` : '';
    const key = cls + '|' + Math.round(frac * 400);
    if (key === lastBar) return;
    lastBar = key;
    barEl.className = cls;
    barEl.firstElementChild.style.width = (frac * 100).toFixed(2) + '%';
    document.body.classList.toggle('pomo-on', active);
  }

  function render() {
    renderBar();
    const pose = currentPose();
    const sparkOn = !!pose.spark;
    if (sparkOn !== document.body.classList.contains('spark-on')) document.body.classList.toggle('spark-on', sparkOn);
    const in3d = use3d() && !xenoOn();
    if (in3d !== document.body.classList.contains('wick3d')) { document.body.classList.toggle('wick3d', in3d); curFrame = null; }
    const t = performance.now(), dt = Math.min(0.05, (t - (lastRenderAt || t)) / 1000);
    lastRenderAt = t;
    if (xenoOn()) {
      if (rays.length) { rays = []; fx.clearRect(0, 0, WIN_W, WIN_H); }
      drawXeno(pose);
      curFrame = null;
    } else if (in3d) {
      // 3D Wick: the flame renders on #buddy3d underneath; this canvas carries his props and the embers on top
      const fr = getFrame({ ...pose, propsOnly: true });
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(fr.canvas, 0, 0);
      curFrame = fr;
      render3d(pose, dt, Math.round(b.fx - WIN_W / 2) + 25, Math.round(b.fy - b.hop - WIN_H) + (WIN_H - 70));
    } else {
      if (rays.length) { rays = []; fx.clearRect(0, 0, WIN_W, WIN_H); }
      const fr = getFrame(pose);
      if (fr !== curFrame) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(fr.canvas, 0, 0);
        curFrame = fr;
      }
    }
    if (b.state === 'scan') { // bio-scan: green tint and a bright scanline sweeping down over his pixels only
      const H = canvas.height, y = Math.floor(((now * 0.9) % 1) * (H + 12)) - 6;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(70,255,134,0.25)';
      ctx.fillRect(0, 0, canvas.width, H);
      ctx.fillStyle = 'rgba(190,255,210,0.95)';
      ctx.fillRect(0, y, canvas.width, 5);
      ctx.restore();
      curFrame = null; // redraw next frame
    }
    const P = xenoOn() ? xPlace() : null;
    const wx = P ? P.wx : Math.round(b.fx - WIN_W / 2);
    const wy = P ? P.wy : Math.round(b.fy - b.hop - WIN_H);
    if (wx !== lastWX || wy !== lastWY) {
      lastWX = wx;
      lastWY = wy;
      if (desk) desk.move(wx, wy);
    }
  }

  // ---------------------------------------------------------------- mouse
  let ignoring = true;
  let drag = null;
  const GRIP_PAD = 7;      // px of slack round Xeno once the pointer is on him
  const HOVER_GRACE = 0.6; // s the pointer can rest on Xeno (time to grab him) before he reacts to it
  let hoverStart = 0, hoverReacted = false;

  function setIgnore(v) {
    if (v === ignoring) return;
    ignoring = v;
    if (desk) desk.setIgnore(v);
  }

  function overBuddy(cx, cy) {
    if (xenoOn() && (lifeBusy() || XHIDDEN.has(b.state))) return false; // an egg, a larva, or he's in the ducts: clicks go through
    if (xenoOn()) {
      // his pixels on the full-window canvas, within 2 px (his legs are thin); once the pointer is on him, within 7 px,
      // so his crawling and twitching can't slide him out from under it between hovering and pressing
      const r = canvas.getBoundingClientRect(), x = Math.round(cx - r.left), y = Math.round(cy - r.top);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
      const pad = ignoring ? 2 : GRIP_PAD;
      const d = ctx.getImageData(Math.max(0, x - pad), Math.max(0, y - pad), pad * 2 + 1, pad * 2 + 1).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
      return false;
    }
    if (use3d()) { // the flame itself, read back from the 3D canvas (props are checked below)
      const r3 = canvas3d.getBoundingClientRect();
      if (w3.hit(cx - r3.left, cy - r3.top)) return true;
    }
    if (!curFrame) return false;
    const r = canvas.getBoundingClientRect();
    const gx = Math.floor((cx - r.left) / SCALE), gy = Math.floor((cy - r.top) / SCALE);
    return gx >= 0 && gx < GW && gy >= 0 && gy < GH && curFrame.grid[gy][gx] !== null;
  }

  window.addEventListener('mousemove', (e) => {
    lookAt = { x: e.clientX, y: e.clientY, t: now };
    if (drag && e.buttons === 0) endDrag(e, false);
    if (drag) return;
    const over = overBuddy(e.clientX, e.clientY);
    setIgnore(!over);
    hovering = over;
    canvas.style.cursor = over ? 'grab' : 'default';
  });
  document.addEventListener('mouseleave', () => { hovering = false; if (!drag) setIgnore(true); });
  // Backup for the mousemove above, fed by main polling the cursor: keeps him grabbable even if Windows has
  // stopped forwarding mouse moves to a click-through window. Always re-sends (main de-dupes) so the two
  // sides can't drift out of sync.
  if (desk && desk.onCursor) desk.onCursor((c) => {
    if (c.inside) lookAt = { x: c.x, y: c.y, t: now };
    // a press that never moved or let go (its release lost while Windows' mouse hook was dead): give up on it
    if (drag && !drag.moved && performance.now() - drag.t0 > 4000) { drag = null; canvas.style.cursor = 'grab'; }
    if (drag || hiddenByUser) return;
    const over = c.inside && overBuddy(c.x, c.y);
    ignoring = !over;
    desk.setIgnore(!over);
    if (over !== hovering) {
      hovering = over;
      canvas.style.cursor = over ? 'grab' : 'default';
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !overBuddy(e.clientX, e.clientY)) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {
      sx: e.screenX, sy: e.screenY,
      ox: e.screenX - b.fx, oy: e.screenY - (b.fy - b.hop),
      moved: false, t0: performance.now(),
      hist: [{ x: e.screenX, y: e.screenY, t: performance.now() }],
    };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (e.buttons === 0) return endDrag(e, false); // button already up: we missed the release
    if (!drag.moved && Math.hypot(e.screenX - drag.sx, e.screenY - drag.sy) > 5) {
      drag.moved = true;
      if (offFloor()) { unstick(); b.climb = null; drag.ox = e.screenX - b.fx; drag.oy = e.screenY - b.fy; } // pulled off the wall
      b.vent = 0; b.peek = null; b.ambushDrop = false;
      if (xenoOn()) { winding(0.3); xs.hiss(true); }
      if (asleep() && desk) desk.setSleeping(false);
      b.hop = 0;
      b.squash = 0;
      b.greeting = null;
      hush();
      setState('held');
      canvas.style.cursor = 'grabbing';
    }
    if (!drag.moved) return;
    b.fx = e.screenX - drag.ox;
    b.fy = e.screenY - drag.oy;
    const t = performance.now();
    drag.hist.push({ x: e.screenX, y: e.screenY, t });
    while (drag.hist.length > 2 && t - drag.hist[0].t > 90) drag.hist.shift();
  });

  function endDrag(e, toss) {
    if (!drag) return;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const d = drag;
    drag = null;
    canvas.style.cursor = 'grab';
    if (!d.moved) return toss ? pet() : undefined; // a real click pets; a lost or cancelled press does nothing
    b.vx = b.vy = 0;
    if (toss && d.hist.length > 1) {
      const a = d.hist[0], z = d.hist[d.hist.length - 1];
      const dt = Math.max(16, z.t - a.t) / 1000;
      b.vx = clamp((z.x - a.x) / dt, -1400, 1400);
      b.vy = clamp((z.y - a.y) / dt, -1400, 1400);
      if (xenoOn() && Math.hypot(b.vx, b.vy) > 700) winding(0.25);
    }
    // dropped onto the CA/RE/TKR window: bio-scan
    const r = ct.connected && ct.rect;
    if (r && settings.caretakerLink && b.fx >= r.x && b.fx <= r.x + r.width && b.fy - 30 >= r.y && b.fy - 30 <= r.y + r.height) {
      return startScan(true);
    }
    setState('fall');
  }
  canvas.addEventListener('pointerup', (e) => endDrag(e, true));
  canvas.addEventListener('pointercancel', (e) => endDrag(e, false));
  // Safety nets: if the release never reaches us (he zoomed or flew out from under a pressed button, a menu
  // popped up mid-press, Windows swallowed the event), a leftover `drag` would make every later grab ignored.
  canvas.addEventListener('lostpointercapture', (e) => { if (drag) endDrag(e, false); });
  window.addEventListener('pointermove', (e) => { if (drag && e.buttons === 0) endDrag(e, false); });
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (desk) desk.showMenu();
  });

  // ---------------------------------------------------------------- pomodoro
  const pomoLeft = () => (pomo.paused ? pomo.remaining : Math.max(0, (pomo.endsAt || 0) - Date.now()));
  const mmss = (ms) => { const sec = Math.ceil(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  /** He doesn't nap while you're focusing or on a break; after the break (awaiting) he may if you've gone. */
  function napAllowed() { return settings.napWhenAway && (pomo.phase === 'off' || pomo.phase === 'awaiting'); }

  function leaveSleep() {
    if (!asleep()) return;
    forcedNap = false;
    if (desk) desk.setSleeping(false);
  }

  /** A soft chime (Web Audio, no sound files): falling notes = focus done, rising = break over. */
  function chime(kind, force = false) {
    if (settings.muted || (!pomo.chime && !force)) return;
    try {
      audioCtx = audioCtx || new AudioContext();
      const notes = kind === 'focus-done' ? [783.99, 659.25, 523.25] : kind === 'cc-needs' ? [659.25, 880, 659.25]
        : kind === 'remind' ? [880, 1174.66, 880, 1174.66] : kind === 'ping' ? [1046.5] : [523.25, 783.99];
      notes.forEach((freq, i) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        const t = audioCtx.currentTime + 0.05 + i * 0.2;
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        o.connect(g).connect(audioCtx.destination);
        o.start(t);
        o.stop(t + 1.2);
      });
    } catch {
      /* no audio device */
    }
  }

  function onPomo(st) {
    pomo = st;
    const free = !airborne(); // if you're carrying him, he picks it up once he lands (chooseNext checks the phase)
    switch (st.event) {
      case 'focus-start':
        if (free) { leaveSleep(); say("let's focus!", 2); setState('work'); }
        break;
      case 'focus-end':
        activeSec = 0; // the pomodoro break counts as your stretch break
        chime('focus-done');
        if (free) {
          leaveSleep();
          if (settings.character === 'wick' && maybeExcite('pomo')) break;
          say(st.long ? 'big break time!' : 'break time!', 3); setState('cheer', 1.6);
        }
        break;
      case 'break-end':
        chime('break-done');
        lastNudge = now;
        if (free) { leaveSleep(); say('ready? click me!', 6); setState('wave', 2.2); }
        break;
      case 'stopped':
        if (b.state === 'work') chooseNext();
        break;
      case 'paused': say('paused', 1.5); break;
      case 'resumed': say('back to it!', 1.5); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- reacting to what you're doing
  const inMeeting = () => settings.reactToApps && activity.kind === 'meeting';
  const claudeMode = () => settings.reactToApps && activity.kind === 'claude';
  const CALM = ['idle', 'look', 'sit', 'walk', 'help', 'think', 'track', 'still'];
  const calm = () => CALM.includes(b.state) && !b.trip && !hiddenByUser;
  const COOLDOWN = { claude: 480, code: 1500, mail: 900, chat: 1800, video: 1200, caretaker: 600 }; // seconds between reactions per app kind

  function onActivity(a) {
    const changed = a.kind !== activity.kind;
    activity = { ...activity, ...a };
    if (changed) { activity.since = now; activity.reacted = false; }
    if (a.inTerminal && ccAlert) ccAlert = null; // you went to look
  }

  /** One reaction when you settle into an app (called ~3 s after switching). */
  function react(kind) {
    if (kind === 'meeting') {
      hush();
      if (b.state === 'walk' || b.state === 'help' || b.state === 'think') setState('sit', rand(20, 40));
      return;
    }
    if (!(kind in COOLDOWN)) return;
    if (now - (lastReact[kind] ?? -1e9) < COOLDOWN[kind] || now - lastAnyReact < 60) return;
    lastReact[kind] = lastAnyReact = now;
    // Wick sometimes gets so excited about what you're doing that he zooms around instead
    if (settings.character === 'wick' && ['claude', 'code', 'video', 'mail'].includes(kind) && maybeExcite(kind)) return;
    switch (kind) {
      case 'claude':
        nextChatter = now + rand(90, 180);
        say(pick(["it's big claude! ✻", 'hi cousin! ✻', 'say hi for me!', 'ooh, what are we asking?', 'claude-ception!']), 2.6);
        return setState('cheer', 1.6);
      case 'code':
        if (Math.random() < 0.4) return;
        say(pick(["let's build!", 'pair programming? ✻', "i'll help!"]), 2.2);
        return setState('help', rand(20, 40));
      case 'mail': {
        const day = new Date().toDateString();
        const first = day !== lastMailDay;
        lastMailDay = day;
        say(first ? 'morning! ☕' : pick(['inbox time ☕', 'coffee & email ☕', 'refill! ☕']), 2.6);
        b.cup = 'mug';
        return setState('sip', rand(8, 12));
      }
      case 'chat':
        if (Math.random() < 0.6) return;
        say(pick(['tell them i said hi!', 'chit chat!', 'o/']), 2.2);
        return setState('wave', 2.2);
      case 'video':
        say(pick(['ooh, what are we watching?', 'popcorn time! 🍿']), 2.6);
        return setState('sit', rand(25, 45));
      case 'caretaker': // the ship's computer: tracker out
        say(ct.connected ? signalsLine() : pick(['hello, ship!', 'tracker on…']), 2.8);
        return setState('track', rand(12, 18));
      default:
    }
  }

  // ---------------------------------------------------------------- Claude Code
  function onClaudeCode(e) {
    if (!settings.ccAlerts) return;
    const free = !airborne() && !asleep() && !hiddenByUser && b.state !== 'waking';
    switch (e.event) {
      case 'start':
        ccWorking.set(e.session, now);
        if (ccAlert && ccAlert.session === e.session) ccAlert = null;
        if (free && calm() && pomo.phase !== 'focus' && !inMeeting() && now - lastCcStart > 300) {
          lastCcStart = now;
          say(pick(["claude's on it! ✻", 'ooh, a task!', "i'll help! ✻"]), 2);
          setState('help', rand(15, 30));
        }
        break;
      case 'done':
      case 'end':
        ccWorking.delete(e.session);
        if (ccAlert && ccAlert.session === e.session) ccAlert = null;
        if (e.event === 'end' || !free) break;
        if (inMeeting()) { say('✓', 1.5); break; }
        if (e.focused || pomo.phase === 'focus') { say('✓ done', 1.5); break; } // you're watching anyway
        if (now - lastCcCheer < 20) break;
        lastCcCheer = now;
        if (settings.character === 'wick' && maybeExcite('cc-done')) break;
        say(`${e.project}: done! ✻`, 3);
        setState('cheer', 1.6);
        break;
      case 'needs': // a permission prompt
        if (e.focused) { if (free) say('!', 1.5); break; }
        ccAlert = { session: e.session, project: e.project, since: now, next: now };
        if (settings.ccSound && !inMeeting()) chime('cc-needs', true);
        break;
      case 'waiting': // idle at the prompt for a while
        if (e.focused || !free || inMeeting() || ccAlert) break;
        say(`${e.project} is waiting for you`, 3.5);
        setState('wave', 2.2);
        break;
      default:
    }
  }

  // ---------------------------------------------------------------- CA/RE/TKR: the ship's computer
  const caretakerFront = () => settings.reactToApps && activity.kind === 'caretaker';
  /** Standing underneath the CA/RE/TKR window (feet below its top edge, within its width). */
  const underShip = () => {
    const r = ct.connected && settings.caretakerLink && ct.rect;
    return !!r && b.fx >= r.x && b.fx <= r.x + r.width && b.fy >= r.y;
  };
  function startTrack(talk) {
    if (talk) say(signalsLine(), 2.6);
    setState('track', rand(12, 20));
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const signalsLine = () => (ct.inbox ? `beep… ${plural(ct.inbox, 'signal')} in the inbox` : 'all quiet on deck…');
  const announceOk = () => !airborne() && !asleep() && !hiddenByUser && b.state !== 'waking' && pomo.phase !== 'focus' && !inMeeting();

  /** A soft tracker ping (Web Audio). */
  function beep(freq = 990, vol = 0.045) {
    if (settings.muted || !settings.trackerBeeps || inMeeting()) return;
    try {
      audioCtx = audioCtx || new AudioContext();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + 0.01;
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g).connect(audioCtx.destination);
      o.start(t);
      o.stop(t + 0.16);
    } catch { /* no audio device */ }
  }

  /** Link update from main.cjs (about once a second while CA/RE/TKR is open). */
  function onCaretaker(c) {
    const prev = ct;
    ct = { ...c };
    if (!c.connected || !prev.connected) return; // first contact sets the baseline quietly
    if (c.coreDone > prev.coreDone) {            // CORE's draft landed
      if (!airborne() && !asleep() && !hiddenByUser) { say('CONTACT! ✻', 2.4); beep(1500, 0.06); setState('alert', 1.6); }
      return;
    }
    if (c.core === 'working' && prev.core !== 'working') {
      if (announceOk()) { say('core is thinking… tracking', 2.6); setState('track', 20); }
      return;
    }
    if (caretakerFront() && announceOk()) {
      if (c.inbox > prev.inbox) { say('new signal!', 2); setState('track', rand(8, 14)); }
      else if (c.inbox === 0 && prev.inbox > 0) { say('all clear ✓', 2.2); setState('cheer', 1.6); }
    }
  }

  /** "$ buddy patrol": sweep to the far end of this screen with the tracker out. */
  function startPatrol() {
    if (airborne() || asleep()) return;
    const [lo, hi] = walkBounds();
    b.targetX = b.fx - lo > hi - b.fx ? lo : hi;
    b.facing = b.targetX > b.fx ? 1 : -1;
    say('patrolling the sector…', 2.2);
    setState('patrol', Math.abs(b.targetX - b.fx) / (WALK_SPEED * 1.3) + 3);
  }

  /** Bio-scan: frozen in a scan beam while CA/RE/TKR types out his specimen report. */
  function startScan(dropped) {
    if (asleep()) leaveSleep();
    hush();
    if (!dropped) b.fy -= 34; // hop up into the beam
    b.vx = b.vy = 0;
    stats.scans++;
    setState('scan', 6.5);
    beep(660, 0.05);
    if (desk) desk.scanned(scanStats());
  }

  function moodLabel() {
    if (asleep()) return 'DREAMING';
    if (stats.pets && now - lastPetAt < 120) return 'ELATED';
    if (nudge) return 'CONCERNED FOR YOU';
    if (ccWorking.size || b.state === 'help') return 'BUSY';
    return 'CONTENT';
  }

  function statusLabel() {
    if (hiddenByUser) return 'STOWED';
    if (asleep()) return ct.connected ? 'HYPERSLEEP' : 'NAPPING';
    return ({ patrol: 'PATROLLING', track: 'TRACKING', scan: 'UNDER BIO-SCAN', work: 'FOCUSING', help: 'ASSISTING', held: 'BEING CARRIED',
      fall: 'AIRBORNE', leap: 'AIRBORNE', sip: 'ON A BREAK', alert: 'ALERT', think: 'THINKING', waking: 'WAKING UP' })[b.state] || 'ON DECK';
  }

  function scanStats() {
    const d = displayAt(b.fx, b.fy);
    return {
      pets: stats.pets, naps: stats.naps, scans: stats.scans, focus: pomo.today || 0,
      minutes: Math.round((Date.now() - stats.born) / 60000), screen: d.primary ? 'PRIMARY' : 'SECONDARY', mood: moodLabel(),
    };
  }

  function pushStatus() {
    const day = new Date().toDateString();
    if (day !== stats.day) { stats.day = day; stats.pets = 0; stats.naps = 0; }
    if (desk) desk.setStatus({ state: statusLabel(), ...scanStats() });
  }

  // ---------------------------------------------------------------- Wick gets excited
  // Now and then (at random, see maybeExcite) Wick gets so excited he turns into a sparkler and zooms around in a
  // loopy flight above where he is, then drops back down and reignites. Off / rarely / sometimes / often in the menu.
  const ZOOM_CROUCH = 0.35;
  const EXCITE_LINES = {
    vibes: ['vibes!! ✦', 'i just feel sparkly!', 'zoom zoom!', "can't contain it!", '✦ wheee ✦', 'good energy today!'],
    claude: ['ooh, Claude is cooking!', 'big brain time ✦', 'claude!! hi!!'],
    code: ['that code looks spicy!', "ooh, what are we building?!", 'ship it! ✦'],
    'cc-done': ['it worked!!', 'claude did the thing!', 'done done done! ✦'],
    video: ['ooh, this part is good!', 'popcorn sparks!'],
    mail: ['inbox energy!', 'so many letters!'],
    pomo: ['you did it!!', 'focus champion ✦'],
    menu: ['you asked for it! ✦', 'wheeeee!', 'here i go!'],
  };
  const EXCITE = { // chance per opportunity (vibes is checked every few seconds, the others on events) and cooldown in seconds
    rarely: { vibes: 0.008, event: 0.12, cooldown: 900 },
    sometimes: { vibes: 0.025, event: 0.3, cooldown: 360 },
    often: { vibes: 0.08, event: 0.6, cooldown: 90 },
  };
  let lastExcite = -1e9;

  /** Maybe get excited about `reason`, depending on the Excitement setting, the cooldown and a dice roll. */
  function maybeExcite(reason) {
    const cfg = EXCITE[settings.excite];
    if (!cfg || now - lastExcite < cfg.cooldown) return false;
    if (Math.random() >= (reason === 'vibes' ? cfg.vibes : cfg.event)) return false;
    return excite(reason);
  }

  /** Crouch, then zoom around as a sparkler along a loopy path above him, then land and reignite. */
  function excite(reason) {
    if (settings.character !== 'wick' || drag || airborne() || asleep() || hiddenByUser || inMeeting() || pomo.phase === 'focus') return false;
    lastExcite = now;
    const wa = currentWa(), [lo, hi] = walkBounds(), x0 = b.fx, y0 = groundY();
    const top = Math.min(420, wa.height * 0.5);
    const pts = [{ x: x0, y: y0 }];
    const n = 4 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) pts.push({ x: clamp(x0 + rand(-420, 420), lo, hi), y: y0 - rand(110, top) });
    pts.push({ x: clamp(x0 + rand(-160, 160), lo, hi), y: y0 });
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    b.zoom = { pts, T: clamp(len / 560, 2.2, 4.5), px: x0, py: y0 };
    say(pick(EXCITE_LINES[reason] || EXCITE_LINES.vibes), 1.2); // short, so it's gone before the sparkler gets going
    setState('zoom', ZOOM_CROUCH + b.zoom.T);
    return true;
  }

  /** Point at u (0..1) along a Catmull-Rom curve through pts. */
  function curveAt(pts, u) {
    const s = Math.min(pts.length - 1.0001, Math.max(0, u * (pts.length - 1))), i = Math.floor(s), t = s - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cr = (a, b1, c, d) => 0.5 * (2 * b1 + (-a + c) * t + (2 * a - 5 * b1 + 4 * c - d) * t * t + (-a + 3 * b1 - 3 * c + d) * t * t * t);
    return { x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y) };
  }

  // ---------------------------------------------------------------- Kami folds something
  /** Refold into a random origami model (never the same one twice in a row), hold it a few seconds, fold back. */
  function startFold() {
    if (settings.character !== 'kami' || airborne() || asleep() || hiddenByUser) return false;
    const form = pick(Object.keys(FOLDS).filter((f) => f !== b.form));
    b.form = form;
    say(pick([`✦ ${FOLDS[form]}! ✦`, `ta-da! ${FOLDS[form]}`, `look, ${FOLDS[form]}!`]), 2.4);
    setState('fold', rand(4, 6));
    return true;
  }

  // ---------------------------------------------------------------- a note for the fire
  // The note's text never reaches this page: the note window only tells main "tossed", and main tells us "burn".
  const BURN_DROP = 0.55; // seconds for the crumpled note to fall into him

  function startBurn() {
    if (hiddenByUser) return;
    if (settings.character !== 'wick' || airborne()) { say('gone ✦', 2); return; }
    if (asleep()) leaveSleep();
    hush();
    b.burnLit = false;
    setState('burn', 2.6);
  }

  /** Soft fire crackle: little bursts of filtered noise scattered over a second and a half (Web Audio, no files). */
  function crackle() {
    if (settings.muted) return;
    try {
      audioCtx = audioCtx || new AudioContext();
      const sr = audioCtx.sampleRate, buf = audioCtx.createBuffer(1, Math.floor(sr * 0.05), sr), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const hp = audioCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      hp.connect(audioCtx.destination);
      for (let i = 0; i < 18; i++) {
        const s = audioCtx.createBufferSource(), g = audioCtx.createGain(), t = audioCtx.currentTime + 0.02 + Math.random() * 1.6;
        s.buffer = buf;
        s.playbackRate.value = 0.6 + Math.random() * 1.2;
        g.gain.value = 0.03 + Math.random() * 0.07;
        s.connect(g).connect(hp);
        s.start(t);
      }
    } catch { /* no audio device */ }
  }

  // ---------------------------------------------------------------- stretch / water nudges
  function nudgeAllowed() {
    return calm() && !asleep() && !inMeeting() && pomo.phase !== 'focus' && !ccAlert && now - lastNudgeAt > 120;
  }

  function startNudge(kind) {
    nudge = { kind, until: now + 45 };
    lastNudgeAt = now;
    if (kind === 'stretch') {
      say(pick(['stretch break? 🙆', 'stretch with me!', 'time to stand & stretch!']), 6);
      setState('nudgeStretch', 12);
    } else {
      say(pick(['sip of water? 💧', 'hydration check! 💧', 'drink some water 💧']), 6);
      b.cup = 'glass';
      setState('sip', 12);
    }
  }

  /** full = start the clock over; otherwise (ignored) ask once more in 15 minutes. */
  function resetNudge(kind, full) {
    const mins = kind === 'stretch' ? settings.stretchMins : settings.waterMins;
    const val = full ? 0 : Math.max(0, (mins - 15) * 60);
    if (kind === 'stretch') activeSec = val; else waterSec = val;
  }

  function nudgeDone() { // you clicked him: did it!
    const kind = nudge.kind;
    nudge = null;
    nudgeRepeat[kind] = 0;
    resetNudge(kind, true);
    say(kind === 'stretch' ? 'ahh, much better ♥' : 'cheers! 💧', 2);
    setState('cheer', 1.6);
  }

  function nudgeIgnored() {
    const kind = nudge.kind;
    nudge = null;
    const again = nudgeRepeat[kind] === 0;
    nudgeRepeat[kind] = again ? 1 : 0;
    resetNudge(kind, !again);
  }

  /** Every frame: app reactions, Claude Code alerts, nudges. */
  function tickReactions() {
    if (hiddenByUser) return;
    tickAlerts();
    if (!activity.reacted && now - activity.since >= 3) {
      if (!settings.reactToApps || now - activity.since > 20) activity.reacted = true; // too late, let it go
      else if (calm() && pomo.phase !== 'focus' && !ccAlert && !nudge) { activity.reacted = true; react(activity.kind); }
    }

    for (const [id, t] of ccWorking) if (now - t > 900) ccWorking.delete(id); // interrupted sessions never send Stop
    if (ccAlert) {
      if (now - ccAlert.since > 600) ccAlert = null;
      else if (now >= ccAlert.next && !airborne() && !asleep() && b.state !== 'waking') {
        ccAlert.next = now + 45;
        if (inMeeting()) say('!', 2);
        else { say(`${ccAlert.project} needs you!`, 4); setState('alert', 2.5); }
      }
    }

    if (alertUp && hovering && !airborne()) { // hover: what was it again?
      const t = `${alertUp.kind === 'remind' ? '⏰ ' : ''}${shortText(alertUp.text, 70)} · click ✓`;
      if (t !== bubbleText) say(t, 0.6, alertUp.kind === 'remind' ? 'remind' : 'notify', true); else bubbleUntil = now + 0.6;
    }
    if (nudge) {
      if (now > nudge.until) nudgeIgnored();
      else if (hovering && !airborne()) { const t = 'click me when done ✓'; if (t !== bubbleText) say(t, 0.6); else bubbleUntil = now + 0.6; }
    } else if (nudgeAllowed()) {
      if (settings.stretchMins && activeSec >= settings.stretchMins * 60) startNudge('stretch');
      else if (settings.waterMins && waterSec >= settings.waterMins * 60) startNudge('water');
    }
  }

  // ---------------------------------------------------------------- desk tools: messages, reminders, dropped files
  // Messages from scripts (/notify), reminders going off and "done!" feedback all come through here. One thing is
  // shown at a time; reminders and alerts are sticky (he keeps reminding you, every 45 s for ten minutes, until you
  // click him). During a call he shows only a "⏰" or "!", never the words: your screen might be shared.
  const REMIND_WALK = 1.4; // seconds he walks out for, sign up, before waving it
  const alertQ = [];       // waiting to be shown: { kind: 'notify' | 'remind', text, title, level, sound, sticky, id, late }
  let alertUp = null;      // the sticky one nagging until you click him (with .next and .until)
  let alertBusyUntil = 0;
  const ALERT_BLOCK = new Set(['held', 'fall', 'leap', 'glide', 'zoom', 'scan', 'lfall', 'planefold', 'planeland', 'peek', 'burn', 'ventin', 'ventout', 'invent', 'ventrattle', 'edgepeek', 'remind', 'catch']);
  const shortText = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const alertFree = () => !drag && !ALERT_BLOCK.has(b.state);

  /** Reminders and alerts go ahead of plain messages (which also wait while he naps). */
  function queueAlert(a) {
    const urgent = a.kind === 'remind' || a.level !== 'info';
    const i = urgent ? alertQ.findIndex((x) => x.kind === 'notify' && x.level === 'info') : -1;
    if (i >= 0) alertQ.splice(i, 0, a); else alertQ.push(a);
    if (alertQ.length > 8) { const j = alertQ.findIndex((x) => x.kind === 'notify'); alertQ.splice(j >= 0 ? j : 0, 1); } // a flood: drop the oldest message
  }
  function onNotifyMsg(n) {
    if (!n || typeof n.text !== 'string') return;
    queueAlert({ kind: 'notify', ...n });
  }
  function onRemindMsg(r) {
    if (!r || typeof r.text !== 'string') return;
    queueAlert({ kind: 'remind', level: 'alert', sound: true, sticky: true, ...r });
  }
  function onRemindCancel(r) { // done or snoozed from his menu
    if (alertUp && alertUp.id === r.id) { alertUp = null; hush(); }
    const i = alertQ.findIndex((a) => a.id === r.id);
    if (i >= 0) alertQ.splice(i, 1);
  }

  function tickAlerts() {
    if (alertUp && now >= alertUp.next) {
      if (now > alertUp.until) alertUp = null; // he stops nagging (a reminder stays under ⏰ in his menu)
      else if (alertFree() && !asleep()) showAlert(alertUp, true);
    }
    if (!alertQ.length || now < alertBusyUntil) return;
    const a = alertQ[0];
    if (xenoOn() && b.state === 'invent') b.dur = Math.min(b.dur, b.t + 1.5); // he comes out of the ducts to tell you
    if (asleep()) { if (a.kind === 'remind' || a.level !== 'info') wake(); return; } // plain messages wait till he's up
    if (!alertFree()) return;
    alertQ.shift();
    showAlert(a, false);
  }

  function showAlert(a, again) {
    if (inMeeting()) { // no words while you're on a call; the real thing once it's over
      say(a.kind === 'remind' ? '⏰' : '!', 3, '', true);
      if (a.sticky) alertUp = { ...a, next: now + 30, until: again ? alertUp.until : now + 600 };
      else if (!again) { alertQ.unshift(a); alertBusyUntil = now + 20; }
      return;
    }
    const room = xenoOn() ? 62 : 90; // his bubble has less headroom (longer text also gets a Windows notification)
    const text = a.kind === 'remind' ? `⏰ ${a.late ? 'missed: ' : ''}${shortText(a.text, room - 12)}` : shortText(a.title ? `${a.title}: ${a.text}` : a.text, room);
    const secs = clamp(3.5 + text.length * 0.06, 3.5, 9);
    say(text, secs, a.kind === 'remind' ? 'remind' : a.level === 'info' ? 'notify' : 'notify urgent', true);
    alertBusyUntil = now + secs + 0.6;
    if (a.sound && !again) chime(a.kind === 'remind' ? 'remind' : 'cc-needs', true);
    else if (a.sound && again && a.kind === 'remind') chime('ping', true);
    if (a.sticky) alertUp = { ...a, next: now + 45, until: again && alertUp ? alertUp.until : now + 600 };
    if (lifeBusy()) return; // an egg or a larva just shows the bubble
    const wallXeno = xenoOn() && offFloor();
    if (a.kind === 'remind') {
      if (xenoOn()) { if (!wallXeno) setState('alert', 2.5); return; }
      const wa = currentWa(), mid = wa.x + wa.width / 2;
      b.remindDir = again || settings.stayPut || Math.abs(mid - b.fx) < 120 ? 0 : Math.sign(mid - b.fx);
      setState('remind', REMIND_WALK + 2.6);
    } else if (a.level === 'info') {
      if (!xenoOn() && (calm() || b.state === 'cheer')) setState('wave', 2.2);
    } else if (!wallXeno) setState('alert', 2.5);
  }

  /** You clicked him while something was waiting for you. */
  function alertDone() {
    const a = alertUp;
    alertUp = null;
    if (a.kind === 'remind' && desk && desk.remindAck) desk.remindAck(a.id);
    say('✓', 1.2, '', true);
    if (airborne() || lifeBusy()) return;
    if (xenoOn()) { if (!offFloor()) setState('pet', 1); } else setState('cheer', 1.2);
  }

  /** Something you asked for got done (a note saved, a reminder set, files zipped…) or didn't. */
  function onCaptured(c) {
    if (!c || typeof c.label !== 'string' || hiddenByUser) return;
    say(c.label, c.kind === 'busy' ? 6 : 2.4, c.kind === 'error' ? 'notify urgent' : '', true);
    alertBusyUntil = Math.max(alertBusyUntil, now + 2);
    if (c.kind === 'busy' || c.kind === 'copy' || lifeBusy() || !alertFree() || asleep() || airborne()) return;
    if (xenoOn()) { setState('pet', 0.9); xs.chitter(); } // a snap of the inner jaw: got it
    else setState('cheer', 1.2);
  }

  // Files dragged onto him: he opens up to catch them (only while they're over his actual pixels, since the window
  // only takes the mouse there), and dropping them pops up what he can do with them (main's drop menu).
  function startCatch() {
    b.catching = true;
    if (!alertFree() || asleep() || lifeBusy() || airborne() || (xenoOn() && offFloor())) return;
    setState('catch', 30);
  }
  function endCatch() {
    if (!b.catching) return;
    b.catching = false;
    if (b.state === 'catch') chooseNext();
  }
  document.addEventListener('dragover', (e) => {
    e.preventDefault(); // (without this, a file dropped on the window would replace the page)
    const over = !hiddenByUser && overBuddy(e.clientX, e.clientY);
    if (e.dataTransfer) e.dataTransfer.dropEffect = over ? 'copy' : 'none';
    if (over && !b.catching) startCatch(); else if (!over && b.catching) endCatch();
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) endCatch(); });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const over = b.catching || overBuddy(e.clientX, e.clientY);
    endCatch();
    if (!over || !desk || !desk.dropFiles || !e.dataTransfer) return;
    if (desk.dropFiles(Array.from(e.dataTransfer.files || []))) {
      if (xenoOn()) { if (!offFloor() && !lifeBusy()) setState('pet', 0.9); xs.chitter(); } // eaten
      else if (!lifeBusy()) setState('cheer', 1.2);
    }
  });
  // middle-click him: quick note
  canvas.addEventListener('auxclick', (e) => { if (e.button === 1 && overBuddy(e.clientX, e.clientY) && desk && desk.capture) desk.capture(); });

  // ---------------------------------------------------------------- desktop feeds
  if (desk) {
    if (desk.onNotify) desk.onNotify(onNotifyMsg);
    if (desk.onRemind) desk.onRemind(onRemindMsg);
    if (desk.onRemindCancel) desk.onRemindCancel(onRemindCancel);
    if (desk.onCaptured) desk.onCaptured(onCaptured);
    desk.onIdle((s) => { // every 2 s
      idleSeconds = s;
      if (s < 120) { activeSec += 2; waterSec += 2; }
      if (s >= 300) activeSec = 0; // a real break resets the stretch clock
      if (asleep()) {
        if (!forcedNap && s < 3) wake();
      } else if (napAllowed() && s >= SLEEP_AFTER && !airborne() && b.state !== 'waking') {
        goSleep(false);
      }
    });
    desk.onDisplays((list) => {
      displays = list;
      if (offFloor()) { unstick(); b.climb = null; setState('fall'); }
      const wa = currentWa();
      if (b.fx < wa.x || b.fx > wa.x + wa.width) b.fx = wa.x + wa.width - 140;
      b.fx = clamp(b.fx, ...walkBounds());
    });
    desk.onPomo(onPomo);
    desk.onActivity(onActivity);
    desk.onClaudeCode(onClaudeCode);
    desk.onCaretaker(onCaretaker);
    if (desk.onPointer) desk.onPointer((c) => {
      if (ptr && now - ptr.t > 0.02 && now - ptr.t < 0.6) { // how fast it's going (smoothed): he reacts to the cursor coming at him
        const dt = now - ptr.t;
        ptrVel = { x: ptrVel.x * 0.4 + ((c.x - ptr.x) / dt) * 0.6, y: ptrVel.y * 0.4 + ((c.y - ptr.y) / dt) * 0.6 };
      } else if (!ptr || now - ptr.t >= 0.6) ptrVel = { x: 0, y: 0 };
      ptr = { x: c.x, y: c.y, t: now };
    });
    if (desk.onHugEnded) desk.onHugEnded(onHugEnded);
    desk.onVisible((v) => {
      hiddenByUser = !v;
      document.body.style.visibility = v ? '' : 'hidden';
      ignoring = true; // main just made the window click-through; next mousemove over him re-enables clicks
      hovering = false;
      if (drag) { drag = null; try { canvas.releasePointerCapture(1); } catch { /* not captured */ } } // a press cut off by hiding
      canvas.style.cursor = 'default';
      if (v) { curFrame = null; render(); } // force a full redraw
    });
    desk.onCommand((c) => {
      if (c.type === 'egg') { if (xenoOn()) startEgg(); return; }
      if (c.type === 'hatch') { hatch(); return; } // test aid
      if (c.type === 'pulloff') { if (b.life === 'hug') b.hugLeft = 0; return; }
      if (c.type === 'adult') { if (b.life) growUpNow(); return; }
      if (lifeBusy() && c.type !== 'settings') return; // an egg (or a clinger, or a larva) doesn't do tricks
      if (c.type === 'settings') {
        const was = settings.character;
        Object.assign(settings, c.settings);
        if (settings.character !== was) characterChanged(true);
      }
      else if (c.type === 'nap') goSleep(true);
      else if (c.type === 'burn') startBurn();
      else if (c.type === 'excite') { if (asleep()) wake(); else if (!excite('menu')) say('not right now!', 1.6); }
      else if (c.type === 'leapnow') { const n = neighbours()[0]; if (n && !airborne() && !asleep()) leap({ dir: n.dir, destId: n.d.id }); } // test aid
      else if (c.type === 'fold') { if (asleep()) wake(); else startFold(); }
      else if (c.type === 'climb') { if (asleep()) wake(); else if (!airborne()) startClimb(!!c.corner); } // test aid
      else if (c.type === 'vent') { if (asleep()) wake(); else startVent(c.dest === 'other' && neighbours()[0] ? neighbours()[0].d.id : null, c.away); } // test aid
      else if (c.type === 'ambush' && xenoOn()) { if (asleep()) wake(); else if (!airborne()) startAmbush(true); }
      else if (c.type === 'charge' && xenoOn() && !airborne() && !asleep()) { if (!startCharge()) startStill(); } // test aid
      else if (c.type === 'still' && xenoOn() && !airborne() && !asleep()) startStill(c.secs || 15); // test aid
      else if (c.type === 'edgepeek' && xenoOn() && !airborne() && !asleep()) { // test aid: peek in from a free side of this screen
        const wa = currentWa(), sides = [-1, 1].filter((s) => !edgeShared(wa, s));
        if (sides.length) startEdgePeek(wa, sides[0]);
      }
      else if (c.type === 'agit' && xenoOn()) b.agit = clamp(Number(c.value) || 0, 0, 1); // test aid
      else if (c.type === 'hiss') startHiss(true); // test aid
      else if (c.type === 'sprint' && xenoOn() && !airborne() && !asleep()) { // test aid: sprint to the far side
        const [lo, hi] = walkBounds();
        b.targetX = b.fx - lo > hi - b.fx ? lo + 40 : hi - 40;
        b.facing = b.targetX > b.fx ? 1 : -1;
        b.sprint = true;
        setState('walk', 30);
      }
      else if (c.type === 'rise' && xenoOn() && !airborne() && !asleep()) setState('rise', 6); // test aid
      else if (c.type === 'nudge') { if (!nudge && !asleep() && !airborne()) startNudge(c.kind); }
      else if (c.type === 'patrol') { if (asleep()) wake(); else startPatrol(); }
      else if (c.type === 'scan') { if (!airborne()) startScan(false); }
      else if (c.type === 'wake') wake();
      else if (c.type === 'travel') {
        if (asleep()) wake();
        else if (xenoOn()) { const n = neighbours()[0]; if (n && !airborne()) startVent(n.d.id, rand(2, 4)); } // on request: a quick trip
        else if (!(settings.character === 'kami' ? flyNow() : startTrip())) say('no other screen?', 1.8);
      }
      else if (c.type === 'wave' && xenoOn() && !asleep() && !drag) startHiss(true);
      else if (c.type === 'wave' && !airborne()) {
        if (asleep()) return wake();
        say('hi!', 2.2);
        setState('wave', 2.2);
      }
    });
  }

  /** Switched buddies from the menu (or at start-up): new look, new tray icon, and a hello from the newcomer. */
  function characterChanged(greet) {
    if (!xenoOn() && b.life) { endHug(); b.life = null; corpse = null; husk = null; reportLife(); setState('fall'); } // the cycle ends with him
    if (!xenoOn() && (offFloor() || XENO_STATES.includes(b.state))) { unstick(); b.climb = null; b.vent = 0; b.peek = null; b.ambushDrop = false; setState('fall'); }
    applyLayout();
    if (desk) desk.setTrayIcon(trayIconDataUrl());
    if (!greet || airborne() || hiddenByUser) return;
    if (asleep()) leaveSleep();
    if (xenoOn()) { startHiss(true); return; }
    say(settings.character === 'wick' ? '*fwoosh!*' : settings.character === 'kami' ? 'kero kero! 🐸' : 'hi again!', 2);
    setState('cheer', 1.6);
  }

  // ---------------------------------------------------------------- start
  async function init() {
    let saved = null;
    if (desk) {
      const boot = await desk.getInit();
      displays = boot.displays;
      Object.assign(settings, boot.settings);
      if (boot.pomo) pomo = boot.pomo;
      if (boot.activity) activity = { ...activity, ...boot.activity, since: 0, reacted: true };
      if (boot.caretaker) ct = { ...ct, ...boot.caretaker };
      saved = boot.pos;
    }
    const savedDisplay = saved && displays.find((d) => d.id === saved.displayId);
    const d = savedDisplay || primary();
    b.fx = savedDisplay ? saved.x : d.wa.x + d.wa.width - 140;
    b.fy = d.wa.y + d.wa.height;
    b.fx = clamp(b.fx, ...walkBounds());
    // drop in from a little above the taskbar, land, and say hi
    b.fy -= 260;
    b.greeting = settings.character === 'kami' ? 'kero!' : xenoOn() ? 'hss.' : 'hi!';
    setState('fall');
    const life = xenoOn() && settings.life;
    if (life && life.stage === 'hug' && life.left > 0) { // mid-ride when you quit: the clinger's straight back on your cursor
      b.fy = groundY(); b.greeting = null;
      b.life = 'hug'; b.hugLeft = life.left;
      setState('hugging');
      if (desk && desk.hugStart) desk.hugStart(null);
      reportLife();
    } else if (xenoOn() && (settings.xenoEgg || (life && life.stage === 'egg'))) { b.fy = groundY(); b.greeting = null; startEgg(); }

    applyLayout();
    render();
    if (desk) {
      desk.setTrayIcon(trayIconDataUrl());
      desk.ready();
    }
    let last = performance.now();
    const loop = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (!hiddenByUser) { // hidden = frozen in place until shown again
        now += dt;
        update(dt);
        render();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    setInterval(pushStatus, 1000); // for CA/RE/TKR's readout and "$ buddy status"
  }

  window.buddy = { b, say, goSleep, wake, settings }; // debug handle
  init();
})();
