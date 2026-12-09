// Deterministic 60 fps film engine: window.render(t) draws time t (seconds).
"use strict";
const BEAT = 60 / (window.FILM_BPM || 128.0);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, p) => a + (b - a) * p;
const prog = (t, a, b) => clamp((t - a) / (b - a));
const eOutExpo = p => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p));
const eOutCubic = p => 1 - Math.pow(1 - p, 3);
const eInCubic = p => p * p * p;
const eIO = p => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const eIOs = p => -(Math.cos(Math.PI * p) - 1) / 2;
const spring = (dt, f = 2.0, d = 7.5) => (dt <= 0 ? 0 : 1 - Math.exp(-d * dt) * Math.cos(2 * Math.PI * f * dt));

const ROOT = "../";
const FRAMES = {
  "c-sunset": 30, "c-neon": 30, "c-ocean": 30, "c-studio": 30, "c-aurora": 30, "c-macro": 30,
};

const stage = document.getElementById("stage");
const pending = [];
const all = [];

function div(parent, cls = "", html = "", style = "") {
  const e = document.createElement("div");
  e.className = cls;
  if (html) e.innerHTML = html;
  if (style) e.style.cssText = style;
  parent.appendChild(e);
  return e;
}
function scene(cls = "") { return div(stage, "scene " + cls); }
function box(parent, w, h, src, cls = "abs", extra = "") {
  const e = div(parent, cls, src ? `<img style="width:100%;height:100%;object-fit:cover;display:block" src="${src}" ${extra}>` : "");
  e.style.width = w + "px"; e.style.height = h + "px";
  e._w = w; e._h = h;
  return e;
}
function vbox(parent, w, h, name, cls = "abs", baseDir = "plates") {
  const e = box(parent, w, h, null, cls);
  const img = document.createElement("img");
  img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block";
  e.appendChild(img);
  e._v = { img, name, baseDir, n: FRAMES[name] ?? 90, cur: -1, fps: baseDir === "assets/clips" ? 24 : 30 };
  return e;
}
function setVid(e, lt, startFrame = 0, loop = true) {
  const v = e._v;
  if (v.fps >= 30 && window.__TC != null) lt -= (window.__T ?? 0) - window.__TC;
  let f = Math.floor(lt * v.fps + startFrame + 1e-4);
  f = loop ? ((f % v.n) + v.n) % v.n : clamp(f, 0, v.n - 1);
  if (f !== v.cur) {
    v.cur = f;
    v.img.src = `${ROOT}${v.baseDir}/${v.name}/${String(f + 1).padStart(4, "0")}.jpg`;
    pending.push(v.img.decode().catch(() => {}));
  }
}

function P(e, x, y, s = 1, o = 1, extra = "") {
  if (o <= 0.001) { e.style.visibility = "hidden"; return; }
  e.style.visibility = "visible";
  e.style.transform = `translate(${x - e._w / 2}px,${y - e._h / 2}px) scale(${s}) ${extra}`;
  e.style.opacity = o;
}
function blur(e, b) { e.style.filter = b > 0.15 ? `blur(${b.toFixed(2)}px)` : "none"; }

function measureAll() {
  for (const e of all) { e._w = e.offsetWidth; e._h = e.offsetHeight; }
}

function edgeLayer(parent, w = 1920, h = 1080) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("class", "edge"); s.setAttribute("width", w); s.setAttribute("height", h);
  parent.appendChild(s);
  s._add = (stroke = "#03DFEF", width = 2.6) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("fill", "none"); p.setAttribute("stroke", stroke);
    p.setAttribute("stroke-width", width); p.setAttribute("stroke-linecap", "round");
    s.appendChild(p);
    p._set = (x1, y1, x2, y2, draw = 1, op = 1) => {
      const mx = (x1 + x2) / 2;
      p.setAttribute("d", `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`);
      const L = p.getTotalLength();
      p.style.strokeDasharray = `${L}`;
      p.style.strokeDashoffset = `${L * (1 - draw)}`;
      p.style.opacity = draw > 0.001 ? op : 0;
    };
    return p;
  };
  return s;
}

const typed = (full, t, a, b) => full.slice(0, Math.round(full.length * prog(t, a, b)));

// Atmosphere & 60fps Film Grain
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const actx = document.getElementById("atmo").getContext("2d");
function drawAtmo(t, on = 0.0) {
  actx.setTransform(1, 0, 0, 1, 0, 0);
  actx.fillStyle = "#000"; actx.fillRect(0, 0, 1920, 1080);
  if (on <= 0.001) return;
  for (let i = 0; i < 140; i++) {
    const sx = hash(i) * 2 - 1, sy = hash(i + 999) * 2 - 1;
    const z = ((hash(i + 77) - t * 0.025) % 1 + 1) % 1 + 0.03;
    const x = 960 + sx * 540 / z, y = 540 + sy * 340 / z;
    if (x < -10 || x > 1930 || y < -10 || y > 1090) continue;
    const a = Math.pow(1 - z, 1.8) * 0.32 * on;
    const r = 0.4 + (1 - z) * 1.4;
    actx.fillStyle = i % 5 === 0 ? `rgba(3,223,239,${a})` : `rgba(235,242,248,${a})`;
    actx.beginPath(); actx.arc(x, y, r, 0, Math.PI * 2); actx.fill();
  }
}

const gctx = document.getElementById("grain").getContext("2d");
const noise = document.createElement("canvas"); noise.width = noise.height = 256;
{
  const nc = noise.getContext("2d"), im = nc.createImageData(256, 256);
  for (let i = 0; i < im.data.length; i += 4) {
    const v = Math.floor(hash(i * 0.37) * 255);
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255;
  }
  nc.putImageData(im, 0, 0);
}
function drawGrain(t) {
  gctx.setTransform(1, 0, 0, 1, 0, 0);
  gctx.clearRect(0, 0, 1920, 1080);
  const v = gctx.createRadialGradient(960, 540, 620, 960, 540, 1220);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.42)");
  gctx.fillStyle = v; gctx.fillRect(0, 0, 1920, 1080);
  gctx.globalAlpha = 0.032;
  const f = Math.floor(t * (window.GRAIN_FPS || 60));
  gctx.translate(-hash(f) * 256, -hash(f + 3) * 256);
  gctx.fillStyle = gctx.createPattern(noise, "repeat");
  gctx.fillRect(0, 0, 1920 + 256, 1080 + 256);
  gctx.globalAlpha = 1;
}
