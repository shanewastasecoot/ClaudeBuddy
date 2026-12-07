/**
 * wick3d.js — Wick as a little 3D flame, drawn live in a WebGL fragment shader (no model files).
 *
 * The body is a signed-distance shape: a round base smooth-blended into five tapering tongues (a tall curling
 * middle one, two mid, two low licks) that bend and sway with time, roughened by rising noise so the outline
 * flickers, with little bits breaking off above the tips. It's ray-marched and lit in 3D, and coloured in fire layers
 * that echo the outline like hand-drawn fire (by how deep inside the silhouette each point is): a red rim going
 * deeper red at the tips, orange, gold and a pale yellow heart, softly blended. A faint glow surrounds him (a
 * bright bloom as a spark). The crab-style eyes, with a shine, can follow a gaze direction.
 *
 * Usage: const w = Wick3D.create(canvas); if (w.ok) w.render(params); w.hit(x, y) → is (x, y) on the flame?
 * params (all optional): time, sx, sy (squash/stretch), lean, yaw (turn), flare (tongue height), scale,
 * open (eye openness, 1 = normal), eyeMode (0 open, 1 happy ^^, 2 closed), eyeY, gx, gy (gaze -1..1),
 * mouth (0/1), dim (0..1 burns low and dark), ball (0..1 morphs into a single spark).
 */
'use strict';
(() => {
  const VS = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
  const FS = `
precision highp float;
uniform vec2 uRes;
uniform float uUnit; // canvas pixels per world unit (the canvas is taller than one unit, for headroom when he flares)
uniform float uT, uSx, uSy, uLean, uYaw, uFlare, uScale, uOpen, uEyeMode, uEyeY, uMouth, uDim, uBall;
uniform vec2 uGaze;

float h3(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// a capsule that tapers from radius r1 at a to r2 at b
float cone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a, pa = p - a;
  float t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * t) - mix(r1, r2, t);
}

// world → the flame's own space (scale about the ground, lean, squash/stretch, turn)
vec3 toLocal(vec3 p) {
  p /= uScale;
  p.x -= uLean * p.y;
  p.x /= uSx; p.y /= uSy;
  float c = cos(uYaw), s = sin(uYaw);
  p.xz = mat2(c, -s, s, c) * p.xz;
  return p;
}

float flame(vec3 q) {
  float sway = sin(uT * 2.3) * 0.08 + sin(uT * 3.7 + 1.0) * 0.04;
  float up = max(q.y - 0.24, 0.0);
  vec3 b = q; b.x -= sway * up * up * 3.0;                                   // tongues curl with the sway
  // flicker: rising noise nudges the tongues sideways (it bends them rather than inflating them, so tips stay sharp)
  b.x += (n3(vec3(q.x * 9.0, q.y * 8.0 - uT * 4.0, q.z * 9.0)) - 0.5) * 0.09 * smoothstep(0.15, 0.8, q.y);
  float body = length((q - vec3(0.0, 0.25, 0.0)) / vec3(1.05, 0.9, 1.0)) - 0.26;
  float F = uFlare;
  float tipY = 0.62 + 0.3 * F + 0.04 * sin(uT * 5.3);
  // five tongues like hand-drawn fire: a tall curling middle one, two mid, two low licks up the sides, each to a point
  float d = smin(body, cone(b, vec3(0.0, 0.3, 0.0), vec3(0.04 * sin(uT * 4.1), tipY, 0.0), 0.2, 0.0), 0.08);
  d = smin(d, cone(b, vec3(-0.12, 0.3, 0.0), vec3(-0.2 + 0.03 * sin(uT * 6.0 + 1.0), 0.5 + 0.18 * F + 0.05 * sin(uT * 7.1), 0.0), 0.11, 0.0), 0.06);
  d = smin(d, cone(b, vec3(0.12, 0.3, 0.0), vec3(0.19 + 0.03 * sin(uT * 5.3 + 2.0), 0.46 + 0.2 * F + 0.05 * sin(uT * 8.0 + 0.5), 0.0), 0.11, 0.0), 0.06);
  d = smin(d, cone(b, vec3(-0.2, 0.22, 0.0), vec3(-0.31 + 0.02 * sin(uT * 7.7), 0.36 + 0.08 * F + 0.04 * sin(uT * 9.1 + 2.0), 0.0), 0.07, 0.0), 0.05);
  d = smin(d, cone(b, vec3(0.2, 0.22, 0.0), vec3(0.31 + 0.02 * sin(uT * 6.9 + 1.0), 0.38 + 0.08 * F + 0.04 * sin(uT * 8.3), 0.0), 0.07, 0.0), 0.05);
  // little pointed flecks of flame breaking off above the tips (not while napping)
  if (uDim < 0.5) for (int i = 0; i < 3; i++) {
    float fi = float(i), k = fract(uT * 0.8 + fi * 0.37), r = 0.02 * (1.0 - k);
    vec3 c = vec3(sin(fi * 7.3 + uT * 0.7) * 0.16, tipY - 0.05 + k * 0.22, 0.0);
    d = min(d, cone(q, c, c + vec3(0.0, r * 2.6, 0.0), r, 0.0));
  }
  // morph into a single spark for crossing screens and zooming around
  return mix(d, length(q - vec3(0.0, 0.8, 0.0)) - 0.06, uBall); // sits higher, so its rays have room all round
}
float sceneD(vec3 p) { return flame(toLocal(p)); }

void main() {
  vec2 f = gl_FragCoord.xy;
  vec3 ro = vec3((f.x - uRes.x * 0.5) / uUnit, f.y / uUnit, -1.0), rd = vec3(0.0, 0.0, 1.0);
  float stepK = 0.6 * uScale * min(min(uSx, uSy), 1.0);
  float t = 0.0, dmin = 10.0;
  bool hit = false;
  for (int i = 0; i < 96; i++) {
    float d = sceneD(ro + rd * t) * stepK;
    dmin = min(dmin, d);
    if (d < 0.0015) { hit = true; break; }
    t += max(d, 0.004);
    if (t > 2.0) break;
  }
  if (!hit) { // a faint warm glow around him; as a spark, a bigger, whiter, flickering bloom
    float a = exp(-max(dmin, 0.0) * mix(40.0, 16.0, uBall)) * mix(0.28, 0.95, uBall) * (1.0 + 0.25 * sin(uT * 41.0) * uBall) * (1.0 - 0.7 * uDim);
    a = clamp(a, 0.0, 1.0);
    vec3 g = mix(vec3(1.0, 0.5, 0.16), vec3(1.0, 0.82, 0.5), uBall);
    gl_FragColor = vec4(g * a, a);
    return;
  }
  vec3 p = ro + rd * t;
  vec2 e = vec2(0.002, 0.0);
  vec3 n = normalize(vec3(sceneD(p + e.xyy) - sceneD(p - e.xyy), sceneD(p + e.yxy) - sceneD(p - e.yxy), sceneD(p + e.yyx) - sceneD(p - e.yyx)));
  vec3 q = toLocal(p);

  // fire layers that echo his outline (like hand-drawn fire): how deep inside the silhouette is this point?
  float inside = -flame(toLocal(vec3(p.xy, 0.0))) * uScale * min(min(uSx, uSy), 1.0);
  float depth = inside - 0.07 * smoothstep(0.3, 0.95, q.y) + 0.03 * (1.0 - smoothstep(0.05, 0.3, q.y)); // inner flames sit lower
  depth += 0.3 * uBall - 0.05 * uDim;
  vec3 rimDeep = vec3(0.74, 0.17, 0.09), rim = vec3(0.91, 0.27, 0.12), orange = vec3(0.97, 0.5, 0.13), gold = vec3(0.99, 0.72, 0.24), heart = vec3(1.0, 0.92, 0.6);
  vec3 col = mix(rimDeep, rim, smoothstep(0.45, 0.6, 1.0 - q.y));          // the rim goes deeper red toward the tips
  col = mix(col, orange, smoothstep(0.035, 0.05, depth));
  col = mix(col, gold, smoothstep(0.08, 0.095, depth));
  col = mix(col, heart, smoothstep(0.125, 0.14, depth));

  // 3D shading: light from the upper left, a soft darkening round the edges, and a sheen
  vec3 L = normalize(vec3(-0.5, 0.75, -0.6));
  float facing = clamp(-n.z, 0.0, 1.0);
  col *= 0.78 + 0.3 * max(dot(n, L), 0.0) + 0.08 * facing;
  col = mix(col * 0.82, col, smoothstep(0.0, 0.45, facing));
  col += pow(max(dot(reflect(rd, n), L), 0.0), 22.0) * 0.28 * (1.0 - 0.7 * uDim);
  col *= mix(1.0, 0.6, uDim);

  // face, on the front: the crab's dark eyes with a little shine
  if (uBall < 0.5 && q.z < 0.0 && facing > 0.25) {
    vec3 ink = vec3(0.23, 0.1, 0.055);
    for (int s = 0; s < 2; s++) {
      vec2 ec = vec2(s == 0 ? -0.095 : 0.095, 0.3 + uEyeY) + uGaze * vec2(0.03, 0.022);
      vec2 d = q.xy - ec;
      if (uEyeMode < 0.5) {
        float h = max(0.05 * uOpen, 0.008);
        if (length(d / vec2(0.028, h)) < 1.0) {
          col = ink;
          if (uOpen > 0.5 && length(d - vec2(-0.009, h * 0.45)) < 0.0095) col = vec3(1.0, 0.95, 0.85); // eye shine
        }
      } else if (uEyeMode < 1.5) { vec2 a = d + vec2(0.0, 0.012); if (abs(length(a) - 0.034) < 0.011 && a.y > 0.0) col = ink; } // ^^
      else if (abs(d.y) < 0.008 && abs(d.x) < 0.036) col = ink; // closed
    }
    if (uMouth > 0.5 && length((q.xy - vec2(0.0, 0.215 + uEyeY * 0.5)) / vec2(0.03, 0.026)) < 1.0) col = ink;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

  /** cssW × cssH is the canvas's CSS size; unitCss is how many CSS px one world unit (his normal height-ish) spans. */
  function create(canvas, cssW = 110, cssH = 100, unitCss = 70) {
    const s = Math.max(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * s);
    canvas.height = Math.round(cssH * s);
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return { ok: false };
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : (console.error(gl.getShaderInfoLog(o)), null); };
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return { ok: false };
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { ok: false };
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    for (const n of ['uRes', 'uUnit', 'uT', 'uSx', 'uSy', 'uLean', 'uYaw', 'uFlare', 'uScale', 'uOpen', 'uEyeMode', 'uEyeY', 'uMouth', 'uDim', 'uBall', 'uGaze']) U[n] = gl.getUniformLocation(prog, n);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    const px = new Uint8Array(4);

    return {
      ok: true,
      render(o = {}) {
        const v = (k, d) => (o[k] === undefined ? d : o[k]);
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform1f(U.uUnit, unitCss * s);
        gl.uniform1f(U.uT, v('time', 0));
        gl.uniform1f(U.uSx, v('sx', 1)); gl.uniform1f(U.uSy, v('sy', 1));
        gl.uniform1f(U.uLean, v('lean', 0)); gl.uniform1f(U.uYaw, v('yaw', 0));
        gl.uniform1f(U.uFlare, v('flare', 1)); gl.uniform1f(U.uScale, v('scale', 1));
        gl.uniform1f(U.uOpen, v('open', 1)); gl.uniform1f(U.uEyeMode, v('eyeMode', 0)); gl.uniform1f(U.uEyeY, v('eyeY', 0));
        gl.uniform1f(U.uMouth, v('mouth', 0)); gl.uniform1f(U.uDim, v('dim', 0)); gl.uniform1f(U.uBall, v('ball', 0));
        gl.uniform2f(U.uGaze, v('gx', 0), v('gy', 0));
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      /** (x, y) in CSS pixels from the canvas's top-left: is that point on his body (not just the glow)? */
      hit(x, y) {
        const X = Math.floor(x * s), Y = Math.floor((cssH - y) * s);
        if (X < 0 || Y < 0 || X >= canvas.width || Y >= canvas.height) return false;
        gl.readPixels(X, Y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px[3] > 200;
      },
    };
  }

  window.Wick3D = { create };
})();
