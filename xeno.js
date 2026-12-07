/*
 * Xeno — a sleek, biomechanical alien buddy, drawn as 16-bit-style pixel art from a little skeleton rather than
 * hand-drawn frames.
 *
 * Each frame is built from a pose: pelvis and shoulders placed per mode, a long domed head pitched around the neck,
 * four jointed legs (two-bone IK; the far pair darker), a segmented bezier tail ending in a blade, a ribcage and dorsal
 * tubes. Every stamp records which way its surface faces, so the body is shaded in tones of blue-black from that,
 * with a glossy streak on the dome and a cool rim along the edges so he reads on dark wallpapers too.
 *
 * The skeleton is laid out in "design units" (36×22) and rasterised at U× that onto a W×H grid; buddy.js draws each
 * grid cell as SCALE screen pixels. Torso and pelvis snap to whole grid cells so the head and teeth don't shimmer
 * as he moves.
 *
 * It always draws side-on facing right with its feet on the bottom row; buddy.js mirrors it for facing left and
 * rotates it onto walls and the ceiling.
 *
 * Usage: Xeno.grid(pose) → H rows of W colours (null = transparent).
 * pose: {
 *   mode: idle | prowl | gallop | crouch | stand | rear | rest | sleep | dangle
 *   ph: 0..1 gait phase, stride: override stride (creeping in a crouch), tail: up | prowl | low | raised | curl |
 *   dangle | tap | stream | stand | lash, tp: 0..1 tail sway phase, jaw: 0 shut | 1 open | 2 inner jaw out,
 *   pitch: extra head pitch (+ = down), k: 0|1 two-beat clock, laptop: bool, spark: 0|1|2 (the Claude ✻),
 *   lift: 0..1 (rearing higher), breathe: 0|1, size: 0..1 (still growing; smaller and centred), pale: 0..2 (lighter chitin),
 *   tailAim: radians (tail 'aim': 0 straight back, + curls up over his back toward the front, like a scorpion),
 *   from: a layout to blend from (the .layout of an earlier grid), u: 0..1 how far from `from` toward this pose
 * }
 * The returned grid also carries .layout (the skeleton actually drawn, numbers only: hand it back as `from` to
 * blend out of it), .mouth and .neck ([x, y] grid cells: the jaw tip and the base of the skull).
 *
 * Xeno.layout(pose) gives just the skeleton: { hip, sh, pitch, arch, headDrop, T: tail bezier, legs }.
 */
(function (root) {
  const U0 = 1.75;                 // grid cells per design unit (full grown)
  const W = 64, H = 44, SCALE = 2; // 128 × 88 on screen
  const TOP = 6;                   // spare rows above the design area: headroom for standing up tall
  // chitin, darkest to brightest: shading picks a tone from how much a surface faces up (and a little forward)
  const TONES = ['#06080c', '#0c1016', '#141a22', '#1d2530', '#28333f', '#384756', '#506477', '#7d93a8', '#c3d3e0'];
  const C = {
    tooth: '#d6dde3', toothD: '#8a949d', gum: '#3b1720', mouth: '#12080b', inner: '#7f8b96', innerH: '#b5c0c9', innerD: '#3e464f',
    blade: '#4f6275', bladeH: '#a9bccc', L: '#a7b0ba', l: '#5f6872', Y: '#8fd8ff', A: '#d97757',
  };

  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** Two-bone IK: the joint between a and c, bones l1 and l2; `front` puts the joint on the +x side. */
  function ik(a, c, l1, l2, front) {
    let dx = c[0] - a[0], dy = c[1] - a[1], d = Math.hypot(dx, dy);
    const max = l1 + l2 - 0.01;
    if (d > max) { dx *= max / d; dy *= max / d; d = max; }
    const th = Math.atan2(dy, dx), al = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d || 1), -1, 1));
    const k1 = [a[0] + l1 * Math.cos(th + al), a[1] + l1 * Math.sin(th + al)];
    const k2 = [a[0] + l1 * Math.cos(th - al), a[1] + l1 * Math.sin(th - al)];
    return (k1[0] > k2[0]) === front ? k1 : k2;
  }
  function bez(p0, p1, p2, p3, u) {
    const v = 1 - u;
    return [v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
      v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1]];
  }

  /** Gait helpers shared by layout(): where a foot is in its step cycle. */
  const walkFootAt = (ph, o, stride) => { // stance slides the foot back along the floor, swing lifts it forward (eased)
    const f = (((ph + o) % 1) + 1) % 1;
    if (f < 0.6) return [stride * (1 - (2 * f) / 0.6), 0];
    const u = (f - 0.6) / 0.4, s = u * u * (3 - 2 * u);
    return [stride * (-1 + 2 * s), -Math.sin(u * Math.PI) * 1.5];
  };
  const gallopFootAt = (ph, o, stride) => { // reaching forward while lifted, pushing back on the ground
    const a = (ph + o) * Math.PI * 2;
    return [stride * Math.cos(a), -Math.max(0, -Math.sin(a)) * 2.4];
  };

  /**
   * The skeleton for a pose, in design units (facing right, floor at FLOOR): pelvis, shoulders, head pitch, how far
   * the spine bows up mid-back, how much the head is held down against the shoulders' bob, the tail's bezier and
   * each leg's targets. All numbers, so two layouts can be blended point by point.
   */
  function layout(p = {}) {
    const mode = p.mode || 'idle', ph = p.ph || 0, tp = p.tp || 0, k = p.k || 0;
    const FLOOR = (H - TOP - 0.5) / U0;
    const sw = Math.sin(tp * Math.PI * 2), sw2 = Math.sin(tp * Math.PI * 2 - 0.9);
    const lift = p.lift || 0, br = p.breathe ? 0.3 : 0;
    const e = Math.cos(ph * Math.PI * 2), rock = Math.sin(ph * Math.PI * 2);
    let hip, sh, pitch, tailMode, arch = 0, headDrop = 0;
    switch (mode) {
      case 'prowl': { // shoulders low and rolling (each front foot planting dips them), the head held dead level
        const dipS = 0.55 * Math.max(0, Math.cos(ph * Math.PI * 4)), dipH = 0.4 * Math.max(0, Math.cos(ph * Math.PI * 4 + Math.PI));
        hip = [13, 12.3 + dipH]; sh = [22, 12.8 + dipS]; pitch = 0.12; tailMode = 'prowl';
        arch = 0.45 * Math.sin(ph * Math.PI * 2); headDrop = -dipS;
        break;
      }
      case 'gallop': hip = [13 - 1.4 * e, 12.2 - 0.6 * rock]; sh = [22.4 + 1.4 * e, 12.4 + 0.6 * rock]; pitch = 0.18; tailMode = 'stream'; arch = 0.7 * rock; break;
      case 'crouch': hip = [12.5, 14.2]; sh = [21.5, 14.8]; pitch = 0.1; tailMode = 'low'; arch = 0.5; break;
      case 'stand': hip = [14.6, 11.2]; sh = [18.6, 5.7 - br]; pitch = 0.05; tailMode = 'stand'; break; // tall and hunched
      case 'rear': hip = [12, 13.4]; sh = [19.8, 8.6 - lift]; pitch = -0.45; tailMode = 'raised'; break;
      case 'rest': hip = [12, 15.6]; sh = [21, 14 - br * 0.5]; pitch = 0.18; tailMode = 'up'; break;
      case 'sleep': hip = [12.5, 17.6]; sh = [21.5, 17.4 - br * 0.5]; pitch = 0.32; tailMode = 'curl'; break;
      case 'dangle': hip = [13, 10.5]; sh = [22, 9.6]; pitch = 0.3; tailMode = 'dangle'; break;
      default: hip = [13, 12.2]; sh = [22, 11.4 - br * 0.6]; pitch = 0; tailMode = 'up';
    }
    pitch = clamp(pitch + (p.pitch || 0), -1.1, 0.8);

    // ---- legs: targets only (the joints are solved after any blending)
    const stride = p.stride ?? (mode === 'prowl' ? 2.3 : mode === 'gallop' ? 3.4 : 0);
    const legs = [];
    const fj = add(sh, [0.4, 1.2]), bj = add(hip, [0.4, 1]);
    const frontLeg = (o, near, dx) => {
      let tgt, claw = 0; // claw: 0 floor, 1 up, 2 down
      if (mode === 'dangle') { tgt = add(fj, [1.5 + dx, 8.5]); claw = 2; }
      else if (mode === 'stand') { tgt = add(fj, [2.2 + dx * 0.5, 7.4 - br]); claw = 2; } // long arms hanging forward
      else if (mode === 'rear') { tgt = add(fj, [4 + dx, 2.2 + (near ? 0 : 0.8)]); claw = 1; }
      else if (p.laptop) tgt = [sh[0] + 6.5 + dx + (near ? (k ? 0 : 0.8) : (k ? 0.8 : 0)), FLOOR - 1 - (near ? (k ? 1 : 0) : (k ? 0 : 1))];
      else if (mode === 'sleep') tgt = [sh[0] + 5 + dx, FLOOR];
      else if (mode === 'rest') tgt = [sh[0] + 4 + dx, FLOOR];
      else if (mode === 'gallop') { const f = gallopFootAt(ph, o, stride); tgt = [sh[0] + 2.6 + dx * 0.4 + f[0], FLOOR + f[1]]; }
      else { const f = walkFootAt(ph, o, stride); tgt = [sh[0] + 3.4 + dx + f[0], FLOOR + f[1]]; }
      legs.push({ front: 1, near: near ? 1 : 0, a: tgt, b: tgt, claw });
    };
    const backLeg = (o, near, dx) => {
      let toe;
      if (mode === 'dangle') toe = add(bj, [1 + dx, 9.5]);
      else if (mode === 'stand') toe = [hip[0] + 2 + dx * 0.8, FLOOR];
      else if (mode === 'sleep') toe = [hip[0] + 4 + dx, FLOOR];
      else if (mode === 'rest') toe = [hip[0] + 2.8 + dx, FLOOR];
      else if (mode === 'gallop') { const f = gallopFootAt(ph, o, stride); toe = [hip[0] + 2 + dx * 0.4 + f[0], FLOOR + f[1]]; }
      else if (mode === 'crouch') { const f = walkFootAt(ph, o, stride); toe = [hip[0] + 2.8 + dx + f[0], FLOOR + f[1]]; }
      else { const f = walkFootAt(ph, o, stride); toe = [hip[0] + 1.8 + dx + f[0], FLOOR + f[1]]; }
      const ankle = mode === 'dangle' ? add(toe, [-0.8, -2.6]) : add(toe, [-2.2, -2.3]);
      legs.push({ front: 0, near: near ? 1 : 0, a: toe, b: ankle, claw: mode === 'dangle' ? 2 : 0 });
    };
    if (mode === 'gallop') { frontLeg(0.08, false, -0.6); backLeg(0.58, false, -0.6); frontLeg(0, true, 0); backLeg(0.5, true, 0); }
    else { frontLeg(0.5, false, -0.9); backLeg(0, false, -0.9); frontLeg(0, true, 0); backLeg(0.5, true, 0); }

    // ---- tail: a bezier from the root (the blade is added when it's drawn)
    const troot = add(hip, [-1.3, -0.5]);
    let T;
    switch (p.tail || tailMode) {
      case 'prowl': T = [troot, add(troot, [-4.2, -1.2]), add(troot, [-6.6, -6 + sw * 0.6]), add(troot, [-9.6, -5 + sw2 * 1.1])]; break; // an S, tip twitching
      case 'stream': T = [troot, add(troot, [-4.2, -1.4]), add(troot, [-7.4, -3.4 + sw * 0.5]), add(troot, [-10.4, -2.6 + sw2 * 0.8])]; break;
      case 'low': T = [troot, add(troot, [-5, 1.2]), add(troot, [-8.5, 2 + sw * 0.4]), add(troot, [-10.6, 0.8 + sw2 * 0.5])]; break;
      case 'raised': T = [troot, add(troot, [-5, -1]), add(troot, [-5 + sw * 0.4, -11]), add(troot, [2.5, -11.6 + sw2 * 0.3])]; break;
      case 'lash': T = [troot, add(troot, [-5, -1]), add(troot, [-6 + sw * 3, -10]), add(troot, [-2 + sw2 * 6, -11.5])]; break;
      case 'stand': T = [troot, add(troot, [-2.6, 4.6]), [2.2, FLOOR + 0.6], [1.2 + sw * 0.5, FLOOR - 4.6 + sw2 * 0.4]]; break; // down behind him, curling up
      case 'curl': T = [troot, add(troot, [-5, 2.5]), [1.5, FLOOR + 0.2], [12 + sw * 0.3, FLOOR - 0.3]]; break;
      case 'dangle': T = [troot, add(troot, [-3, 3]), add(troot, [-5.5 + sw * 0.5, 7]), add(troot, [-4 + sw2, 9.8])]; break;
      case 'tap': T = [troot, add(troot, [-5, -1]), add(troot, [-4, -11]), add(troot, [3.5, -8.6 + (k ? 1.6 : 0)])]; break;
      case 'aim': { // the tip pointed at something: back and low (0) round to over his back, aimed forward (~2.6)
        const a = clamp(p.tailAim || 0, -0.35, 2.7), dir = (r, ang) => [-Math.cos(ang) * r, -Math.sin(ang) * r];
        T = [troot, add(troot, [-4.6, -0.6 - a * 0.9]), add(troot, add(dir(8.4, a * 0.78), [sw * 0.25, 0])), add(troot, dir(11.2, a))];
        break;
      }
      default: T = [troot, add(troot, [-6, 0.5]), add(troot, [-10 + sw * 1.4, -8]), add(troot, [-4 + sw2 * 1.7, -10])];
    }
    return { hip, sh, pitch, arch, headDrop, T, legs };
  }

  const lerpN = (a, b, u) => a + (b - a) * u;
  /** Blend two layouts (u = 0 → a, 1 → b). Claw shapes switch halfway. */
  function mixLayout(a, b, u) {
    if (!a || u >= 1) return b;
    return {
      hip: lerp(a.hip, b.hip, u), sh: lerp(a.sh, b.sh, u), pitch: lerpN(a.pitch, b.pitch, u),
      arch: lerpN(a.arch, b.arch, u), headDrop: lerpN(a.headDrop, b.headDrop, u),
      T: b.T.map((q, i) => lerp(a.T[i], q, u)),
      legs: b.legs.map((L, i) => ({ ...L, a: lerp(a.legs[i].a, L.a, u), b: lerp(a.legs[i].b, L.b, u), claw: u < 0.5 ? a.legs[i].claw : L.claw })),
    };
  }

  function grid(p = {}) {
    const jaw = p.jaw || 0;
    // a youngster is the same skeleton drawn smaller: kept mid-grid and shifted down so his feet stay on the bottom row
    const size = p.size || 1, U = U0 * size, OX = size < 1 ? Math.round((1 - size) * W * 0.42) : 0, OY = (H - TOP - 0.5) * (1 - size);
    const snap = (v) => [Math.round(v[0] * U) / U, Math.round(v[1] * U) / U];
    // each cell: null, or { m: material, l: light } (body materials are shaded at the end)
    const g = Array.from({ length: H }, () => new Array(W).fill(null));
    const put = (gx, gy, cell) => { gx = Math.floor(gx) + OX; gy = Math.floor(gy + OY) + TOP; if (gx >= 0 && gx < W && gy >= 0 && gy < H) g[gy][gx] = cell; };
    const pix = (x, y, m, l = 0) => put(x * U, y * U, { m, l }); // one cell at a design point
    const toCell = (v) => [Math.floor(v[0] * U) + OX, Math.floor(v[1] * U + OY) + TOP];
    /** A shaded ball, lit from above (and a touch from the front). m: 'b' body, 'f' far limb, 'h' dome. */
    const ball = (cx, cy, r, m, bias = 0) => {
      const gx = cx * U, gy = cy * U, gr = Math.max(0.55, r * U);
      if (gr < 0.8) return put(gx, gy, { m, l: bias });
      for (let y = Math.floor(gy - gr); y <= Math.ceil(gy + gr); y++) for (let x = Math.floor(gx - gr); x <= Math.ceil(gx + gr); x++) {
        const dx = (x + 0.5 - gx) / gr, dy = (y + 0.5 - gy) / gr;
        if (dx * dx + dy * dy <= 1) put(x, y, { m, l: -dy * 0.95 + dx * 0.2 + bias });
      }
    };
    const seg = (a, b, r0, r1, m, bias = 0) => {
      const n = Math.max(2, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) * U) / 0.5));
      for (let i = 0; i <= n; i++) { const u = i / n, q = lerp(a, b, u); ball(q[0], q[1], r0 + (r1 - r0) * u, m, typeof bias === 'function' ? bias(u) : bias); }
    };
    const limb = (pts, r, m) => { for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], r, r * 0.85, m); };

    // ---- the skeleton: this pose's, or partway from an earlier one
    const Lay = mixLayout(p.from, layout(p), p.from ? clamp(p.u ?? 1, 0, 1) : 1);
    const hip = snap(Lay.hip), sh = snap(Lay.sh), pitch = Lay.pitch, T = Lay.T;

    // ---- legs: two-bone IK onto the (blended) targets
    const fj = add(sh, [0.4, 1.2]), bj = add(hip, [0.4, 1]);
    const legs = Lay.legs.map((L) => {
      const claw = ['floor', 'up', 'down'][L.claw];
      if (L.front) return { near: !!L.near, pts: [fj, ik(fj, L.a, 4.6, 5.6, false), L.a], claw };
      const knee = ik(bj, L.b, 4.4, 4.6, true);
      return { near: !!L.near, pts: [bj, knee, L.b, L.a], claw, knee };
    });
    const drawLeg = (L) => {
      const m = L.near ? 'b' : 'f';
      limb(L.pts, 0.7, m);
      if (L.knee) ball(L.knee[0] + 0.3, L.knee[1] - 0.4, 0.55, m, 0.6); // knee spur
      const end = L.pts[L.pts.length - 1];
      const fingers = L.claw === 'floor' ? [[1.6, 0], [1.1, -0.15], [-0.9, 0]] : L.claw === 'up' ? [[1.3, -1.1], [1.5, -0.2], [1, 0.8]] : [[0.6, 1.4], [-0.3, 1.5], [1.2, 1.1]];
      for (const f of fingers) seg(end, add(end, f), 0.32, 0.26, m, 0.3); // long three-fingered claws
    };

    // ---- tail: vertebrae along the bezier, a blade at the end
    const drawTail = () => {
      const N = 80;
      let len = 0, prev = T[0];
      for (let i = 0; i <= N; i++) {
        const u = i / N, q = bez(T[0], T[1], T[2], T[3], u);
        len += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
        prev = q;
        const ring = (len * 1.1) % 1; // vertebrae: swell in the middle, pinch at the joints
        ball(q[0], q[1], (1.25 - 0.78 * u) * (0.78 + 0.28 * Math.sin(ring * Math.PI)), 'b', ring < 0.22 ? -1 : 0.1);
      }
      const a = bez(T[0], T[1], T[2], T[3], 0.95), e3 = T[3];
      let d = [e3[0] - a[0], e3[1] - a[1]];
      const n = Math.hypot(d[0], d[1]) || 1;
      d = [d[0] / n, d[1] / n];
      const nrm = [-d[1], d[0]];
      for (let i = 0; i <= 16; i++) { // the blade: a long leaf, its upper edge catching the light
        const u = i / 16, w = Math.sin(Math.min(1, u * 1.35) * Math.PI) * 0.6;
        const c = add(e3, [d[0] * u * 3.2, d[1] * u * 3.2]);
        for (let s = -w; s <= w + 0.01; s += 0.2) pix(c[0] + nrm[0] * s, c[1] + nrm[1] * s, s > 0.15 ? 'blade' : 'bladeH');
      }
      seg(add(e3, [d[0] * 0.6, d[1] * 0.6]), add(e3, [d[0] * 0.1 + nrm[0] * 1.2, d[1] * 0.1 + nrm[1] * 1.2]), 0.3, 0.22, 'b', 0.5); // back barb
    };

    // ---- head: a long dome swept back over the shoulders, the jaw at the front
    const neck = snap(add(Lay.sh, [2, -1.6 + Lay.headDrop]));
    const hp = (v) => add(neck, rot(v, pitch));
    const back = hp([-3.6, -3.4]), front = hp([8, 1.1]);
    const PROFILE = [[0, 1.0], [0.15, 1.9], [0.35, 2.45], [0.6, 2.15], [0.8, 1.6], [1, 1.05]];
    const radius = (u) => {
      for (let i = 1; i < PROFILE.length; i++) if (u <= PROFILE[i][0]) {
        const [u0, r0] = PROFILE[i - 1], [u1, r1] = PROFILE[i];
        return r0 + ((u - u0) / (u1 - u0)) * (r1 - r0);
      }
      return 1.05;
    };
    const drawHead = () => {
      seg(sh, neck, 1.5, 1.25, 'b', (u) => (Math.floor(u * 5) % 2 ? -0.6 : 0.1)); // ridged neck
      for (let i = 0; i <= 56; i++) { const u = i / 56, q = lerp(back, front, u); ball(q[0], q[1], radius(u), 'h', u < 0.65 ? 0.25 : 0); }
      // brow line where the smooth dome meets the face
      for (let i = 0; i <= 12; i++) { const u = 0.6 + i * 0.025, q = lerp(back, front, u), r = radius(u); pix(...add(q, rot([0, r * 0.2], pitch)), 'b', -1.5); }
      // mouth: lips along the bottom; open drops the lower jaw; 2 shoots the inner jaw out
      // the lower jaw hinges well forward, under the face (not back under the dome), and stays slim
      const hinge = hp([5.2, 2.3]), lipTip = hp([7.7, 2.15]);
      const jawTip = jaw ? hp([7.1, 4.2]) : lipTip;
      seg(hinge, jawTip, 0.5, 0.42, 'b', -0.3); // under the teeth, so they show
      if (jaw) {
        seg(hp([5.5, 2.5]), hp([7.4, 2.9]), 0.8, 0.75, 'mouth');
        seg(hp([5.6, 2.35]), hp([7.4, 2.45]), 0.28, 0.28, 'gum');
        for (let x = 5.6; x <= 7.8; x += 0.55) { pix(...hp([x, 1.95]), 'tooth'); pix(...hp([x + 0.25, 2.15]), 'toothD'); }
        for (let u = 0.35; u <= 0.95; u += 0.3) pix(...add(lerp(hinge, jawTip, u), rot([0.2, -0.45], pitch)), 'tooth');
      } else {
        for (let x = 5.4; x <= 7.8; x += 0.55) pix(...hp([x, 1.9]), Math.round(x / 0.55) % 2 ? 'tooth' : 'toothD');
      }
      if (jaw === 2) { // the inner jaw: a dark fleshy shaft from deep in the open mouth, a pale head with teeth on the end
        const root = hp([5.4, 2.75]), mid = hp([7.6, 2.75]), tip = hp([9.7, 2.7]);
        seg(root, mid, 0.62, 0.62, 'innerD');
        seg(mid, tip, 0.62, 0.7, 'inner');
        seg(hp([6.4, 2.45]), tip, 0.15, 0.15, 'innerH');
        for (const dy of [-0.55, 0, 0.55]) pix(...hp([10.2, 2.7 + dy]), 'tooth');
      }
    };
    const shineHead = () => { // glossy dome: a long bright streak along the top, a softer one under it, a glint at the front
      for (let i = 0; i <= 50; i++) {
        const u = 0.1 + (i / 50) * 0.58, q = lerp(back, front, u), r = radius(u);
        const top = add(q, rot([0, -(r - 0.85)], pitch)), under = add(q, rot([0, -(r - 1.45)], pitch));
        pix(top[0], top[1], 'spec', u < 0.48 ? 8 : 7);
        if (u > 0.2 && u < 0.45) pix(under[0], under[1], 'spec', 6);
      }
      pix(...add(lerp(back, front, 0.84), rot([0, -0.8], pitch)), 'spec', 7);
    };

    // ---- assemble, back to front
    legs.filter((L) => !L.near).forEach(drawLeg);
    drawTail();
    // dorsal tubes: four pipes sweeping back off the shoulders (they follow the torso's angle)
    const ang = Math.atan2(sh[1] - hip[1], sh[0] - hip[0]);
    const tube = (v) => add(sh, rot(v, ang - Math.atan2(-0.8, 9)));
    [[[-0.8, -1.8], [-4.4, -5.5], 0.72], [[-2.4, -1.5], [-6.2, -4.8], 0.66], [[-3.8, -1.2], [-7.4, -3.6], 0.58], [[-5, -0.9], [-8, -2.6], 0.5]]
      .forEach(([a, b2, r], i) => {
        const A = tube(a), B = tube(b2);
        seg(A, B, r, r * 0.8, i % 2 ? 'f' : 'b', 0.2);
        ball(B[0], B[1], r * 0.85, 'b', 0.9);
      });
    // torso: ribcage to pelvis along a spine that bows (it rolls as he prowls), ribs in relief, spine ridge on top
    const len = Math.hypot(sh[0] - hip[0], sh[1] - hip[1]), up = [(sh[1] - hip[1]) / len, -(sh[0] - hip[0]) / len];
    const mid = add(lerp(hip, sh, 0.5), [up[0] * Lay.arch, up[1] * Lay.arch]);
    const spine = (u) => (u < 0.5 ? lerp(hip, mid, u * 2) : lerp(mid, sh, u * 2 - 1));
    for (let i = 0, n = Math.ceil(len * U * 2); i <= n; i++) { const u = i / n, q = spine(u); ball(q[0], q[1], 1.55 + 0.6 * u, 'b', (u * 9) % 1 < 0.3 ? -1.1 : 0.15); }
    ball(hip[0], hip[1], 1.6, 'b');
    for (let i = 1; i <= 6; i++) { const q = spine(i / 7), r = 1.55 + (0.6 * i) / 7; ball(q[0] + up[0] * (r + 0.1), q[1] + up[1] * (r + 0.1), 0.42, 'b', 0.8); }
    drawHead();
    legs.filter((L) => L.near).forEach(drawLeg);

    // ---- shade to colours: tone from facing, rim-lit edges, the far side darker
    const out = Array.from({ length: H }, () => new Array(W).fill(null));
    const filled = (x, y) => x >= 0 && x < W && y >= 0 && y < H && g[y][x];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = g[y][x];
      if (!c) continue;
      if (C[c.m]) { out[y][x] = C[c.m]; continue; }
      let t = 2.6 + c.l * 1.9 + (c.m === 'h' ? 0.5 : 0) - (c.m === 'f' ? 1.4 : 0) + (p.pale || 0);
      if (!filled(x, y - 1)) t += 1.6;                                                    // sky above: a cool rim
      else if (!filled(x - 1, y) || !filled(x + 1, y) || (!filled(x, y + 1) && y < H - 1)) t = Math.max(t, 4); // silhouette edge
      out[y][x] = TONES[clamp(Math.round(t), 0, 6)];
    }
    // the dome's shine goes on top, unshaded
    shineHead();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] && g[y][x].m === 'spec') out[y][x] = TONES[g[y][x].l];

    // ---- props
    const P = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) out[y][x] = c; };
    if (p.laptop) {
      for (let x = 45; x <= 60; x++) { P(x, H - 1, C.l); P(x, H - 2, x === 60 ? C.l : C.L); }
      for (let y = H - 12; y <= H - 1; y++) { P(62, y, C.l); P(61, y, y > H - 3 ? C.l : C.Y); }
    }
    if (p.spark) {
      const cx = 54, cy = 2;
      P(cx, cy, C.A);
      const arms = p.spark === 1 ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [-1, -1], [1, -1], [-1, 1]];
      for (const [ax, ay] of arms) { P(cx + ax, cy + ay, C.A); P(cx + 2 * ax, cy + 2 * ay, C.A); }
    }
    out.layout = Lay;
    out.mouth = toCell(hp(jaw ? [7.2, 3.6] : [7.4, 2.4]));
    out.neck = toCell(neck);
    return out;
  }

  root.Xeno = { W, H, SCALE, grid, layout };
  if (typeof module !== 'undefined') module.exports = root.Xeno;
})(typeof window !== 'undefined' ? window : globalThis);
