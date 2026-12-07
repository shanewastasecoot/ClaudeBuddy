/*
 * XenoLife — the stages before Xeno is grown, as 16-bit-style pixel art in his blue-black chitin, with a cold teal
 * glow of their own (the newborns still soft and pale): a ribbed egg pod that splits into three petals, the clinger that hatches from it and rides your
 * cursor (a six-legged, glass-backed tick with a coiled tail and two feelers), and the larva that bursts out
 * (a wet, segmented eel with a spined skull, a three-part mandible mouth and glowing spots down its flank).
 *
 * Same idea as xeno.js: shapes built from stamped, lit balls, then shaded to a palette with a cool rim light.
 *
 * XenoLife.egg(pose)     → { W, H, grid }          side view, sitting on the bottom row
 *   pose: { open 0..1, pulse 0..1, quiver -1..1, empty: bool }
 * XenoLife.clinger(pose) → { W, H, hx, hy, cx, cy, grid }  clutching a pointer from behind (belly toward you), its tip at cell (hx, hy); (cx, cy) its middle
 *   pose: { mode: grip | leap | curl, t 0..1 (breath/twitch phase), squeeze 0..1 }
 * XenoLife.larva(pose)   → { W, H, grid }          side view facing right, on the bottom row
 *   pose: { mode: slither | rear | coil, ph 0..1, mouth 0..1 }
 * XenoLife.husk(grid)    → the same shape as a pale, see-through shed skin (colours with alpha)
 * Colours are '#rrggbb' (husks: '#rrggbbaa'); null is transparent. Draw each cell as SCALE screen pixels.
 */
(function (root) {
  const SCALE = 2;
  const TONES = ['#06080c', '#0c1016', '#141a22', '#1d2530', '#28333f', '#384756', '#506477', '#7d93a8', '#c3d3e0'];
  const GLOW = ['#08231f', '#0d3d37', '#126157', '#1c8f7d', '#3cc4a8', '#9ff2dc', '#e4fff6'];
  const FLESH = ['#14070c', '#2a0e18', '#451727', '#652338', '#88364c'];
  // the newborns aren't hardened yet: pale bone-and-tan skin, a pinker belly (the shell darkens as he grows)
  const PALE = ['#3a2219', '#5c3a28', '#80573c', '#a27652', '#bf946b', '#d6b088', '#e8c9a5', '#f5e2c8', '#fff4e6'];
  const PINK = ['#5a2a2c', '#80403c', '#a85d55', '#c97f72', '#e2a596'];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k];
  const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const norm = (v) => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n]; };
  function bez(p0, p1, p2, p3, u) {
    const v = 1 - u;
    return [v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
      v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1]];
  }

  /**
   * A grid to stamp onto. Materials: 'b' chitin (lit), 'w' wet newborn chitin (flesh underneath), 'g' glow (l is
   * the brightness, 0..6), 'x' flesh, 'k' a fixed chitin tone (l = index), or a literal '#colour'.
   */
  function raster(W, H) {
    const g = Array.from({ length: H }, () => new Array(W).fill(null));
    const put = (x, y, m, l = 0) => { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && x < W && y >= 0 && y < H) g[y][x] = { m, l }; };
    const ball = (cx, cy, r, m, bias = 0) => {
      if (r < 0.8) return put(cx, cy, m, bias);
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r;
        if (dx * dx + dy * dy <= 1) put(x, y, m, -dy * 0.95 + dx * 0.2 + bias);
      }
    };
    const seg = (a, b, r0, r1, m, bias = 0) => {
      const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
      for (let i = 0; i <= n; i++) { const u = i / n, q = lerp(a, b, u); ball(q[0], q[1], r0 + (r1 - r0) * u, m, typeof bias === 'function' ? bias(u) : bias); }
    };
    const chain = (pts, r0, r1, m, bias = 0) => { for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], r0 + ((r1 - r0) * (i - 1)) / (pts.length - 1), r0 + ((r1 - r0) * i) / (pts.length - 1), m, bias); };
    const shade = (lift = 0, skin = TONES, belly = FLESH, rims = true) => {
      const out = Array.from({ length: H }, () => new Array(W).fill(null));
      const filled = (x, y) => x >= 0 && x < W && y >= 0 && y < H && g[y][x];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = g[y][x];
        if (!c) continue;
        if (c.m[0] === '#') { out[y][x] = c.m; continue; }
        if (c.m === 'g') { out[y][x] = GLOW[clamp(Math.round(c.l), 0, 6)]; continue; }
        if (c.m === 'x') { out[y][x] = FLESH[clamp(Math.round(2 + c.l * 1.4), 0, 4)]; continue; }
        if (c.m === 'k') { out[y][x] = TONES[clamp(Math.round(c.l), 0, 8)]; continue; }
        if (c.m === 'w' && c.l < -0.7) { out[y][x] = belly[clamp(Math.round(3.2 + c.l * 1.3), 0, 4)]; continue; } // the soft underbelly
        let t = 2.6 + c.l * 1.9 + lift + (c.m === 'w' ? 0.7 : 0) - (c.m === 'f' ? 1.4 : 0);
        if (!rims) { /* flat: lit by its own shape only */ } else if (!filled(x, y - 1)) t += 1.6; // sky above: a cool rim
        else if (!filled(x - 1, y) || !filled(x + 1, y) || (!filled(x, y + 1) && y < H - 1)) t = Math.max(t, 4); // silhouette edge
        out[y][x] = skin[clamp(Math.round(t), 0, 7)];
      }
      return out;
    };
    return { g, put, ball, seg, chain, shade };
  }

  /** A one-pixel dark outline round a shaded grid, so a small pale thing still reads on a light background. */
  function outline(g, col) {
    const H = g.length, W = g[0].length, o = g.map((r) => r.slice());
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (g[y][x]) continue;
      if ((x > 0 && g[y][x - 1]) || (x < W - 1 && g[y][x + 1]) || (y > 0 && g[y - 1][x]) || (y < H - 1 && g[y + 1][x])) o[y][x] = col;
    }
    return o;
  }

  // ------------------------------------------------------------------ the egg
  // A ribbed pod on a dark resin mat, rooted to the floor by tendrils. Its cap is three petals sealed by glowing seams;
  // opening, the side petals tip outward and the front one folds down toward you, showing the wet inside.
  function egg(p = {}) {
    const W = 30, H = 36, R = raster(W, H), FL = H - 1;
    const open = clamp(p.open || 0, 0, 1), pulse = clamp(p.pulse || 0, 0, 1), empty = !!p.empty;
    const qx = Math.round((p.quiver || 0) * 0.8); // the cap shudders a cell side to side
    const cx = 15, cy = 20.5, rx = 9 + pulse * 0.4, ryT = 13, ryB = 12, SPLIT = 15, SEAM = 0.3;
    const ryAt = (y) => (y < cy ? ryT : ryB);
    const half = (y) => {
      const v = (y - cy) / ryAt(y);
      if (Math.abs(v) >= 1) return 0;
      return rx * Math.sqrt(1 - v * v) * (y < cy ? 1 - 0.18 * Math.pow((cy - y) / ryT, 1.5) : 1); // a little pointier on top
    };
    /** Skin light at a point of the closed pod, or null off it. */
    const skin = (sx, sy) => {
      const hw = half(sy);
      if (hw <= 0) return null;
      const nx = (sx - cx) / hw;
      if (Math.abs(nx) > 1) return null;
      const ny = (sy - cy) / ryAt(sy), nz = Math.sqrt(Math.max(0, 1 - nx * nx));
      const rib = Math.cos(Math.asin(nx) * 7 + sy * 0.12); // ridges running up the pod, with a slight twist
      const l = -ny * 0.75 + nz * 0.3 - nx * 0.25 + (rib > 0.7 ? 0.3 : rib < -0.75 ? -0.4 : 0) - (empty ? 0.45 : 0);
      return { nx, hw, l };
    };

    // resin mat and roots
    for (let y = FL - 2; y <= FL; y++) for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / 13.5, dy = (y + 0.5 - (FL + 0.4)) / 2.4;
      if (dx * dx + dy * dy <= 1) R.put(x, y, 'b', -0.9 - dy * 0.4);
    }
    for (const s of [-1, 1]) {
      R.chain([[cx + s * 7, FL - 1.4], [cx + s * 10.5, FL - 0.5], [cx + s * 14.2, FL - 0.2]], 0.8, 0.45, 'b', -0.2);
      R.chain([[cx + s * 4, FL - 0.8], [cx + s * 6.5, FL + 0.1], [cx + s * 9.5, FL - 0.1], [cx + s * 12, FL + 0.2]], 0.6, 0.4, 'b', -0.4);
    }
    // the pod below the cap
    for (let y = Math.floor(SPLIT); y < H; y++) for (let x = 0; x < W; x++) {
      if (y + 0.5 < SPLIT) continue;
      const s = skin(x + 0.5, y + 0.5);
      if (s) R.put(x, y, 'b', s.l);
    }

    // the open mouth: a wet, dark hollow (with a glow down in it while something's inside)
    if (open > 0.04) {
      const crx = half(SPLIT) * 0.9, cry = 0.6 + open * 2.4;
      for (let y = Math.floor(SPLIT - cry); y <= Math.ceil(SPLIT + cry); y++) for (let x = 0; x < W; x++) {
        const dx = (x + 0.5 - cx) / crx, dy = (y + 0.5 - (SPLIT + 0.3)) / cry, d = dx * dx + dy * dy;
        if (d > 1) continue;
        if (!empty && d < 0.45) R.put(x, y, 'g', 1 + pulse * 2 + (0.45 - d) * 3);
        else R.put(x, y, 'x', empty ? -1.5 : -1 + d * 0.8);
      }
      if (empty) for (const [x0, len] of [[cx - 5, 5], [cx + 3, 3], [cx + 6, 6]]) for (let i = 0; i < len; i++) R.put(x0, SPLIT + cry * 0.6 + i, 'g', 1); // what's left, running down the sides
    }

    // the cap: three petals, mapped back to where they'd be on the closed pod
    const sideHalf = half(SPLIT);
    const petal = (side) => { // side -1 left, 1 right: curling back and outward about its outer hinge, like a peeled bud
      const h = [cx + side * sideHalf * (1 + open * 0.08), SPLIT], a = side * open * 0.75, shrink = 1 - open * 0.42;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const s = add(h, mul(rot([x + 0.5 - qx - h[0], y + 0.5 - h[1]], -a), 1 / shrink));
        if (s[1] >= SPLIT) continue;
        const k = skin(s[0], s[1]);
        if (!k || (side < 0 ? k.nx >= -SEAM : k.nx <= SEAM)) continue;
        R.put(x, y, 'b', k.l + (open ? -0.15 - open * 0.3 : 0));
      }
    };
    petal(-1);
    petal(1);
    if (open > 0.35 && !empty) { // the clinger, waking: its glass back and hooked legs over the rim
      const u = (open - 0.35) / 0.65;
      for (const s of [-1, 1]) for (const k of [0, 1]) {
        const a = [cx + s * (1.6 + k * 1.7), SPLIT + 0.4], b = [cx + s * (2.6 + k * 2.3), SPLIT - (1.6 + k * 1.1) * u - 0.3];
        R.seg(a, b, 0.5, 0.42, 'b', 0.3);
        R.seg(b, add(b, [-s * 0.9, 0.7]), 0.36, 0.3, 'b', 0.5);
      }
      R.ball(cx, SPLIT - 0.2 - u * 1.4, 1.9, 'g', 2.2 + pulse * 1.5);
    }
    // the front petal folds toward you; past edge-on it hangs down over the pod, inside out
    const f = Math.cos(open * Math.PI * 0.82);
    if (Math.abs(f) > 0.07) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const sy = SPLIT + (y + 0.5 - SPLIT) / f, sx = x + 0.5 - qx;
        if (sy >= SPLIT) continue;
        const k = skin(sx, sy);
        if (!k || Math.abs(k.nx) > SEAM) continue;
        if (f > 0) R.put(x, y, 'b', k.l + 0.1);
        else R.put(x, y, 'x', 0.2 - (SPLIT - sy) * 0.08);
      }
    } else for (let x = Math.round(cx - sideHalf * SEAM); x <= Math.round(cx + sideHalf * SEAM); x++) R.put(x + qx, SPLIT, 'b', 0.6);
    // sealed: the seams glow, brighter as it pulses
    if (open === 0) {
      for (let y = 0; y < SPLIT; y++) for (let x = 0; x < W; x++) {
        const k = skin(x + 0.5 - qx, y + 0.5);
        if (k && Math.abs(Math.abs(k.nx) - SEAM) * k.hw < 0.5) R.put(x, y, 'g', 1.2 + pulse * 2.8);
      }
      R.put(cx + qx, Math.round(cy - ryT * 0.98), 'g', 2 + pulse * 3); // where the seams meet, at the tip
    }
    return { W, H, grid: R.shade() };
  }

  // ------------------------------------------------------------------ the clinger
  // Clutching the pointer from behind it, so you see its underside (your real arrow always draws on top): the arrow
  // lies across its belly (head at the tip, tail off the far end), six long knuckled legs reach out round it from
  // sockets in the belly and curl back in, a thick ringed tail coils off behind. The belly is pale plates round a soft
  // pink middle that heaves as it breathes.
  function clinger(p = {}) {
    const W = 40, H = 40, R = raster(W, H), hx = 14, hy = 12;
    const mode = p.mode || 'grip', t = p.t || 0, sq = clamp(p.squeeze || 0, 0, 1);
    const br = Math.sin(t * Math.PI * 2);
    const F = norm([-0.38, -0.92]), S = [-F[1], F[0]]; // F toward the tip (along the arrow); S across it
    const C0 = [hx + 2.4, hy + 5]; // the middle of the arrow
    const at = (a, b) => [C0[0] + F[0] * a + S[0] * b, C0[1] + F[1] * a + S[1] * b];
    const dead = mode === 'curl', leap = mode === 'leap';

    // tail: thick and ringed, coiling off the back (streaming out behind in a leap; curled up tight when dead)
    let T;
    if (leap) T = [at(-6.5, 0), at(-11, 0.8), at(-14.5, -1 + br * 0.8), at(-18, 0.6)];
    else if (dead) T = [at(-6.5, 0), at(-10.5, -2.5), at(-10, -7), at(-6, -6)];
    else T = [at(-6, 0), at(-12, -1.8), at(-15, 3.4 + br * 0.7), at(-11.2, 7 + br * 0.3)];
    let prev = T[0], len = 0;
    for (let i = 0; i <= 80; i++) {
      const u = i / 80, q = bez(T[0], T[1], T[2], T[3], u);
      len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q;
      const ring = (len * 0.9) % 1;
      R.ball(q[0], q[1], (1.5 - 1 * u) * (0.82 + 0.22 * Math.sin(ring * Math.PI)), 'b', ring < 0.2 ? -1.1 : 0.2);
    }
    const tipDir = norm([T[3][0] - T[2][0], T[3][1] - T[2][1]]);
    R.seg(T[3], add(T[3], add(mul(tipDir, 1.4), mul([-tipDir[1], tipDir[0]], 1))), 0.45, 0.25, 'b', 0.6); // the barb

    // legs, fanned out evenly round the shell like the fingers of a hand: hip → knuckle (straight out) → fingertip,
    // which bends back in to hook round whatever it's holding (flung wide and straight in a leap, folded when dead)
    const legs = [], ray = (r, th, s) => [C0[0] + (F[0] * Math.cos(th) + S[0] * s * Math.sin(th)) * r, C0[1] + (F[1] * Math.cos(th) + S[1] * s * Math.sin(th)) * r];
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const th = [0.72, 1.45, 2.18][i], tw = Math.sin((t + i * 0.31 + (s > 0 ? 0.5 : 0)) * Math.PI * 2) * 0.35;
      const hip = ray(3.1, th, s);
      let knee, tip, hook;
      if (leap) { knee = ray(9.2, th - 0.04, s); tip = ray(12.8, th - 0.12, s); hook = ray(13.4, th - 0.2, s); }
      else if (dead) { knee = ray(7.4, th + 0.25, s); tip = ray(4.4, th + 0.5, s); hook = ray(3.2, th + 0.3, s); }
      else {
        knee = ray(10 + tw - sq * 0.6, th + 0.04, s);
        tip = ray(13 - sq * 1.1, th - 0.08, s);
        hook = ray(12.2 - sq * 1.4, th - 0.27 - sq * 0.08, s);
      }
      legs.push([hip, knee, tip, hook]);
    }
    const drawLeg = ([hip, knee, tip, hook]) => {
      R.ball(hip[0], hip[1], 1.05, 'b', -0.45); // the socket
      R.seg(hip, knee, 0.85, 0.6, 'b', 0.05);
      R.seg(knee, tip, 0.55, 0.42, 'b', 0.25);
      R.seg(tip, hook, 0.4, 0.25, 'b', 0.5);
      R.ball(knee[0], knee[1], 0.95, 'b', 0.75); // the knuckle
    };

    // head (mostly under the arrow's tip) and the two feelers clasped round the tip
    R.ball(...at(6.6, 0), 2.3, 'b', 0.3);
    for (const s of [-1, 1]) {
      const P = leap ? [at(8.4, s * 1.2), at(10.6, s * 3), at(12.4, s * 3.8), at(13.2, s * 3)]
        : dead ? [at(8.4, s * 1.2), at(8.6, s * 3), at(6.8, s * 3.6), at(5.8, s * 2.6)]
          : [at(8, s * 1.1), at(9.8, s * 2.7), at(11.2, s * (2 - sq * 0.4)), at(11.3, s * (0.7 - sq * 0.3))];
      let q0 = P[0];
      for (let i = 1; i <= 18; i++) { const q = bez(P[0], P[1], P[2], P[3], i / 18); R.seg(q0, q, 0.45 - i * 0.008, 0.45 - (i + 1) * 0.008, 'b', 0.45); q0 = q; }
    }

    // the belly: pale plates round the rim, a soft pink middle creased across (swelling as it breathes), a mouth slit
    const A = 6.8, B = 5.4 * (1 - sq * 0.05), soft = 0.6 + br * 0.06 + sq * 0.05;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = [x + 0.5 - C0[0], y + 0.5 - C0[1]];
      const a = v[0] * F[0] + v[1] * F[1], b = v[0] * S[0] + v[1] * S[1];
      const ea = a / A, wb = B * (1 - 0.14 * ea), eb = b / wb, d = ea * ea + eb * eb;
      if (d > 1) continue;
      const nz = Math.sqrt(1 - d), wy = F[1] * ea + S[1] * eb;
      if (ea > 0.42 && ea < 0.7 && Math.abs(b) < 0.9) { R.put(x, y, '#3a1a1c'); continue; } // the mouth
      if (Math.abs(eb) < soft * Math.sqrt(Math.max(0, 1 - ea * ea)) && ea < 0.75) {
        const crease = (a + 20) % 1.7 < 0.5;
        R.put(x, y, PINK[clamp(Math.round(1.6 + nz * 1.8 - (crease ? 1.4 : 0) - (dead ? 1 : 0) + br * 0.3), 0, 4)]);
        continue;
      }
      const plate = (a - 0.12 * b * b + 20) % 2.2 < 0.55; // the plate seams, curving forward at the sides
      R.put(x, y, 'b', -0.25 + nz * 0.5 - wy * 0.35 - (plate ? 0.9 : 0) - (dead ? 0.5 : 0));
    }
    legs.forEach(drawLeg); // rooted in the belly, so in front of it
    return { W, H, hx, hy, cx: C0[0], cy: C0[1], grid: outline(R.shade(0.9, PALE, FLESH, false), '#2e1c13') };
  }

  // ------------------------------------------------------------------ the larva
  // A wet, segmented eel: thin tail to a thick neck, a spined skull, a three-part mandible mouth, two small forelimbs
  // tucked under the neck, glowing spots down its flank and a soft wine underbelly.
  function larva(p = {}) {
    const W = 48, H = 24, R = raster(W, H), FL = H - 0.5;
    const mode = p.mode || 'slither', ph = p.ph || 0, mouth = clamp(p.mouth || 0, 0, 1);
    const rad = (u) => 0.5 + 2.1 * Math.pow(u, 0.55); // u: 0 tail tip → 1 neck
    const N = 90, spine = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, r = rad(u);
      let q;
      if (mode === 'rear') { // the back two thirds on the floor, the front reared up like a cobra
        if (u < 0.55) q = [4 + (u / 0.55) * 18, FL - r];
        else q = bez([22, FL - rad(0.55)], [28, FL - 1.8], [25.5, FL - 11], [31, FL - 13.6], (u - 0.55) / 0.45);
      } else if (mode === 'coil') { // a tight spiral, head up and out
        const th = Math.PI * 0.4 + u * Math.PI * 2.1, cr = 2 + u * 4.2;
        q = [16 + Math.cos(th) * cr, FL - 7 - Math.sin(th) * cr * 0.95];
      } else { // slithering: humps travel along it
        const hump = Math.max(0, Math.sin((u * 1.7 - ph) * Math.PI * 2)) * 1.4 * (0.25 + u * 0.75);
        q = [5 + u * 29 - hump * 0.5, FL - r - hump];
      }
      spine.push(q);
    }
    let len = 0;
    for (let i = 0; i <= N; i++) {
      const u = i / N, q = spine[i];
      if (i) len += Math.hypot(q[0] - spine[i - 1][0], q[1] - spine[i - 1][1]);
      const ring = (len * 0.95) % 1;
      R.ball(q[0], q[1], rad(u) * (0.84 + 0.2 * Math.sin(ring * Math.PI)), 'w', ring < 0.2 ? -0.35 : 0.2);
    }
    // glowing spots down its flank
    len = 0;
    let next = 2.5;
    for (let i = 1; i <= N; i++) {
      len += Math.hypot(spine[i][0] - spine[i - 1][0], spine[i][1] - spine[i - 1][1]);
      if (len >= next && i / N > 0.12 && i / N < 0.93) { next += 3.2; const q = spine[i]; R.put(q[0], q[1] + rad(i / N) * 0.15, 'g', 3.2); }
    }
    // head
    const neck = spine[N], d = norm([neck[0] - spine[N - 6][0], neck[1] - spine[N - 6][1]]);
    const up = rot(d, -Math.PI / 2), dn = rot(d, Math.PI / 2);
    const H1 = add(neck, mul(d, 2.2)), H2 = add(neck, mul(d, 4.3));
    // forelimbs, tucked under the neck
    for (const o of [-0.8, 0.6]) {
      const a = add(add(neck, mul(d, o)), mul(dn, 1.6)), b = add(a, add(mul(d, 1.4), mul(dn, 1)));
      R.seg(a, b, 0.5, 0.4, 'w', 0.1);
      R.seg(b, add(b, mul(d, 0.8)), 0.3, 0.25, 'k', 6);
    }
    R.seg(neck, H1, 2.6, 2.45, 'w', 0.3);
    R.seg(H1, H2, 2.45, 1.15, 'w', 0.25);
    // three spines raked back along the skull
    for (const o of [0.2, 1.4, 2.6]) {
      const base = add(add(neck, mul(d, o)), mul(up, 1.8 - o * 0.25));
      R.seg(base, add(base, add(mul(up, 1.3), mul(d, -0.9))), 0.45, 0.22, 'w', 0.8);
    }
    // the mouth: upper and lower mandibles, a shorter middle one, wet flesh between when they part
    const hinge = add(add(neck, mul(d, 2.4)), mul(dn, 0.7));
    const upD = rot(d, -mouth * 0.45), loD = rot(d, mouth * 0.85), midD = rot(d, mouth * 0.25);
    if (mouth > 0.05) {
      for (let u = 0; u <= 1; u += 0.12) R.seg(add(hinge, mul(upD, 2.6 * u)), add(hinge, mul(loD, 2.4 * u)), 0.35, 0.35, 'x', -0.5);
    }
    R.seg(hinge, add(hinge, mul(upD, 2.8)), 0.6, 0.35, 'w', 0.4);
    R.seg(hinge, add(hinge, mul(loD, 2.5)), 0.55, 0.35, 'w', 0.1);
    if (mouth > 0.05) {
      R.seg(hinge, add(hinge, mul(midD, 1.9)), 0.4, 0.3, 'w', 0.6);
      for (const D of [upD, loD, midD]) { const tip = add(hinge, mul(D, D === midD ? 2.1 : 2.8)); R.put(tip[0], tip[1], 'k', 8); }
    } else {
      R.seg(add(hinge, mul(d, 0.4)), add(hinge, mul(d, 2.4)), 0.2, 0.2, 'g', 2.4); // the seam of the shut mouth, glowing faintly
    }
    return { W, H, grid: R.shade(0, PALE, PINK) };
  }

  /** A shed skin: same outline, pale and see-through, its edges a little more solid. */
  function husk(grid) {
    const H = grid.length, W = grid[0].length;
    const has = (x, y) => x >= 0 && x < W && y >= 0 && y < H && grid[y][x];
    return grid.map((row, y) => row.map((c, x) => {
      if (!c) return null;
      const edge = !has(x - 1, y) || !has(x + 1, y) || !has(x, y - 1) || !has(x, y + 1);
      return edge ? '#8f9ca8b4' : (x + y) % 3 ? '#c6d0d855' : '#a9b6c070';
    }));
  }

  root.XenoLife = { SCALE, egg, clinger, larva, husk };
  if (typeof module !== 'undefined') module.exports = root.XenoLife;
})(typeof window !== 'undefined' ? window : globalThis);
