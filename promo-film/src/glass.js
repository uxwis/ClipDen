// Liquid Glass displacement lens + ClipDen icon & SF-style symbols.
"use strict";
const LG = (() => {
  const NS = "http://www.w3.org/2000/svg";
  let defs = null;
  const made = new Map();

  function lens(w, h, r, band = 22, strength = 32) {
    w = Math.round(w); h = Math.round(h); r = Math.min(r, w / 2, h / 2);
    const key = `${w}x${h}r${r}b${band}s${strength}`;
    if (made.has(key)) return made.get(key);
    if (!defs) {
      const s = document.createElementNS(NS, "svg");
      s.setAttribute("width", 0); s.setAttribute("height", 0); s.style.position = "absolute";
      defs = document.createElementNS(NS, "defs");
      s.appendChild(defs); document.body.appendChild(s);
    }
    const S = 0.5, cw = Math.ceil(w * S), ch = Math.ceil(h * S);
    const c = document.createElement("canvas"); c.width = cw; c.height = ch;
    const g = c.getContext("2d"), im = g.createImageData(cw, ch);
    const hx = w / 2 - r, hy = h / 2 - r;
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const x = (i + 0.5) / S - w / 2, y = (j + 0.5) / S - h / 2;
      const qx = Math.abs(x) - hx, qy = Math.abs(y) - hy;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), out = Math.hypot(ox, oy);
      const d = r - (out + Math.min(Math.max(qx, qy), 0));
      let nx = 0, ny = 0;
      if (out > 0) { nx = Math.sign(x) * ox / out; ny = Math.sign(y) * oy / out; }
      else if (qx > qy) nx = Math.sign(x); else ny = Math.sign(y);
      const k = d < band ? Math.pow(1 - Math.max(d, 0) / band, 2.2) : 0;
      const p = (j * cw + i) * 4;
      im.data[p] = 128 + 127 * nx * k;
      im.data[p + 1] = 128 + 127 * ny * k;
      im.data[p + 2] = 128;
      im.data[p + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const id = "lens" + made.size, f = document.createElementNS(NS, "filter");
    f.setAttribute("id", id); f.setAttribute("x", 0); f.setAttribute("y", 0);
    f.setAttribute("width", w); f.setAttribute("height", h);
    f.setAttribute("filterUnits", "userSpaceOnUse");
    f.setAttribute("primitiveUnits", "userSpaceOnUse");
    f.setAttribute("color-interpolation-filters", "sRGB");
    f.innerHTML = `<feImage href="${c.toDataURL()}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
      <feDisplacementMap in="SourceGraphic" in2="map" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/>`;
    defs.appendChild(f);
    const u = `url(#${id})`; made.set(key, u);
    return u;
  }

  const backdrop = (w, h, r, blur = 22, o = {}) =>
    `${o.flat ? "" : lens(w, h, r, o.band, o.strength) + " "}blur(${blur}px) saturate(${o.sat ?? 1.85}) brightness(${o.bright ?? 1.07})`;

  function surface(parent, w, h, r = 34, o = {}) {
    const e = document.createElement("div");
    e.className = "lg " + (o.cls ?? "");
    e.style.cssText = `width:${w}px;height:${h}px;--r:${r}px;${o.css ?? ""}`;
    if (!document.body.classList.contains("tex")) {
      e.style.backdropFilter = backdrop(w, h, r, o.blur ?? 22, o);
    }
    parent.appendChild(e);
    e._w = w; e._h = h;
    return e;
  }

  // Exact 3-pebble ClipDen mark from ui/icon.svg
  const PEBBLES_SVG = (px, bg = false) => `<svg width="${px}" height="${px}" viewBox="0 0 236 236" fill="none" style="display:block;overflow:visible">
    ${bg ? `<rect width="236" height="236" rx="44" fill="#181C22"/>` : ""}
    <path d="M187.156 89.1738C193.005 88.5344 199.103 90.3701 203.331 95.0839C209.033 101.401 209.986 111.471 209.888 120.056C209.772 130.287 209.028 140.9 208.061 151.089C206.625 166.194 206.413 184.294 192.886 192.675C186.781 196.457 179.749 197.48 172.914 198.516C166.438 199.467 159.946 200.273 153.443 200.934C139.868 202.388 125.167 204.107 111.578 204.049C101.448 204.07 90.0265 202.091 88.9605 188.229C88.8054 186.062 88.9241 183.882 89.313 181.751C89.8638 178.589 90.7699 175.285 91.5887 172.19L94.8665 160.033C96.1252 155.431 97.4098 150.837 98.72 146.253C99.953 141.904 101.13 137.605 102.791 133.433C104.093 130.08 105.831 126.961 107.947 124.179C114.58 115.488 123.697 111.973 133.018 108.249L148.188 102.293L165.492 95.6032C171.966 93.1279 180.454 89.7855 187.156 89.1738Z" fill="#20AFFF"/>
    <path d="M124.364 32.119C125.956 31.9606 128.616 32.1083 130.181 32.256C141.822 33.3544 152.954 39.172 163.231 44.5368C168.899 47.5066 174.521 50.5646 180.095 53.7096C182.167 54.8876 184.227 56.0886 186.273 57.3125C192.385 60.9607 200.01 66.0644 195.565 74.2579C192.733 79.4781 182.797 81.8834 177.425 83.551L161.355 88.5299C141.872 94.5893 121.583 101.002 101.871 106.163C84.633 110.329 70.0104 112.64 52.1083 109.789C34.9385 107.055 27.7455 94.4318 40.0805 80.2091C45.619 73.8231 52.6907 69.1366 59.7848 64.465C64.8162 61.1695 69.8797 57.9243 74.9746 54.7296C81.5408 50.5565 88.0604 46.4321 94.7777 42.505C104.088 37.0617 113.507 32.8101 124.364 32.119Z" fill="#5AD363"/>
    <path d="M56.0481 117.177C59.5978 116.91 64.5343 117.136 68.1138 117.226C72.347 117.33 76.3777 117.558 80.5538 118.202C90.3899 119.721 96.1442 127.098 94.6639 137.132C94.064 141.199 92.957 145.065 91.8203 149.049C90.5823 153.375 89.3223 157.695 88.0403 162.007C86.6095 166.852 85.1356 171.685 83.6187 176.504C81.1306 184.448 78.7566 192.908 71.8935 198.26C69.3605 200.235 66.8815 201.153 63.8715 202.055C62.0497 202.492 60.1957 202.779 58.3277 202.914C30.4757 204.942 27.6652 184.113 26.3449 162.026C25.6116 149.761 24.6599 136.64 33.447 126.617C39.4834 119.732 47.3213 117.676 56.0481 117.177Z" fill="#03DFEF"/>
  </svg>`;

  const TILE = "radial-gradient(120% 120% at 50% 26%,#1C242C 0%,#0E1318 58%,#06080B 100%)";
  const clipdenIcon = (px, glow = 0) => `<div class="tile" style="width:${px}px;height:${px}px;background:${TILE};${glow ? `box-shadow:inset 0 0 0 .8px rgba(255,255,255,.18),0 0 ${px * 0.38}px rgba(3,223,239,.32);` : ""}">
    <i style="position:absolute;inset:12%;border-radius:50%;background:radial-gradient(circle,rgba(3,223,239,.22),transparent 70%)"></i>
    <div style="position:relative;filter:drop-shadow(0 0 ${Math.max(1, px * 0.04)}px rgba(3,223,239,.55))">${PEBBLES_SVG(Math.round(px * 0.72), false)}</div></div>`;

  const sym = {
    check: (px, c = "#5AD363") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;flex:none"><circle cx="12" cy="12" r="11" fill="${c}"/><path d="M7 12.4l3.2 3.2L17.2 8.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    ring: (px, p, c = "#03DFEF") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;flex:none;transform:rotate(-90deg)"><circle cx="12" cy="12" r="9.5" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="2.6"/><circle cx="12" cy="12" r="9.5" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round" pathLength="1" stroke-dasharray="${Math.max(p, 0.001)} 1"/></svg>`,
    spin: (px, t, c = "#03DFEF") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;flex:none;transform:rotate(${(t * 380) % 360}deg)"><circle cx="12" cy="12" r="9.5" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2.6"/><circle cx="12" cy="12" r="9.5" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round" pathLength="1" stroke-dasharray=".30 1"/></svg>`,
    dot: (c, px = 8) => `<i style="display:block;flex:none;width:${px}px;height:${px}px;border-radius:50%;background:${c};box-shadow:0 0 ${px}px ${c}"></i>`,
    play: (px, c = "#fff") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;flex:none"><path d="M8 5.5v13l10.5-6.5z" fill="${c}"/></svg>`,
    search: (px, c = "rgba(245,245,247,.75)") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" style="display:block;flex:none"><circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.1-4.1"/></svg>`,
    brain: (px, c = "#03DFEF") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block;flex:none"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/></svg>`,
    link: (px, c = "#20AFFF") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" style="display:block;flex:none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
    film: (px, c = "#5AD363") => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block;flex:none"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/></svg>`,
    cursor: (px = 28) => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;filter:drop-shadow(0 4px 10px rgba(0,0,0,.6))"><path d="M4.5 3.2L19.2 10.6l-6.3 1.7-2.7 6.2z" fill="#fff" stroke="#0c1218" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  };

  return { lens, backdrop, surface, clipdenIcon, PEBBLES_SVG, sym };
})();
