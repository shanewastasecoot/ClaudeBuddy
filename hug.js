/*
 * The clinger riding your cursor (Xeno's life cycle). This page only draws: main.cjs moves its little window with
 * the pointer and tells it what to do — 'leap' (flying at the pointer from the egg), 'grip' (holding on: breathing,
 * twitching, squeezing now and then), 'convulse' (the larva's about to burst out), 'pop' (a spray of bits), 'off'.
 */
(function () {
  const L = window.XenoLife, cv = document.getElementById('c'), ctx = cv.getContext('2d'), S = L.SCALE;
  let mode = 'off', since = performance.now(), key = '', last = performance.now();
  let flecks = [];
  const q12 = (v) => Math.floor((((v % 1) + 1) % 1) * 12) / 12;

  function draw(g) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let y = 0; y < g.length; y++) for (let x = 0; x < g[y].length; x++) {
      if (!g[y][x]) continue;
      ctx.fillStyle = g[y][x];
      ctx.fillRect(x * S, y * S, S, S);
    }
  }

  function burst() { // bits of pale skin and glow flying out from the pointer
    const { cx, cy } = L.clinger({});
    const cols = ['#f5e2c8', '#d6b088', '#a27652', '#3cc4a8', '#9ff2dc', '#c97f72'];
    flecks = [];
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 120;
      flecks.push({ x: cx * S, y: cy * S, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, c: cols[i % cols.length] });
    }
  }

  window.hugDesktop.onMode((m) => {
    mode = m;
    since = performance.now();
    key = '';
    if (m === 'pop') burst();
  });

  function frame(t) {
    const s = (t - since) / 1000, dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (mode === 'off') {
      if (key !== 'off') { ctx.clearRect(0, 0, cv.width, cv.height); key = 'off'; }
    } else if (mode === 'pop') {
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.globalAlpha = Math.max(0, 1 - s / 0.45);
      for (const f of flecks) {
        f.vy += 320 * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        ctx.fillStyle = f.c;
        ctx.fillRect(Math.round(f.x / S) * S, Math.round(f.y / S) * S, S, S);
      }
      ctx.globalAlpha = 1;
    } else {
      let pose;
      if (mode === 'leap') pose = { mode: 'leap', t: q12(s * 1.4) };
      else if (mode === 'convulse') { const n = Math.floor(s / 0.07); pose = { mode: 'grip', t: q12(n * 0.37), squeeze: n % 2 }; }
      else pose = { mode: 'grip', t: q12(s / 2.6), squeeze: s % 7 > 6.4 ? 1 : 0 }; // breathing, and a tighter grip every few seconds
      const k = JSON.stringify(pose);
      if (k !== key) { key = k; draw(L.clinger(pose).grid); }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
