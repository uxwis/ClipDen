// ClipDen Launch Film — beat-synced 60 fps edit combining Blender 3D plates and Liquid Glass UI.
"use strict";
const TEXMODE = new URLSearchParams(location.search).has("tex");

if (TEXMODE) {
  document.documentElement.style.background = document.body.style.background = "transparent";
  document.body.classList.add("tex");
  for (const id of ["atmo", "fx", "grain", "fade"]) document.getElementById(id).style.display = "none";
  const st = div(stage, "", "", "position:absolute;left:0;top:0");
  window.TEXNAMES = Object.keys(CDK.TEX);
  window.setTex = async n => {
    st.innerHTML = CDK.TEX[n]();
    await document.fonts.ready;
    await Promise.all([...st.querySelectorAll("img")].map(i => i.decode().catch(() => {})));
    return true;
  };
} else {
  // Beat grid: 128 BPM -> BEAT = 0.46875s, BAR = 1.875s, T0 = 3.75s (2 bars intro)
  const T0 = 3.75, BAR = 4 * BEAT, B = b => T0 + b * BAR;
  window.DURATION = B(22); // 45.00 s
  window.GRAIN_FPS = 60;

  // 3D plates rendered by blender/clipden.py at 30 fps (interpolated cleanly on playback)
  Object.assign(FRAMES, {
    "p-hook": 113,    // 0.00 - 3.75 s (3.75s @ 30fps)
    "p-open": 113,    // 3.75 - 7.50 s (3.75s @ 30fps)
    "p-dive": 169,    // 13.125 - 18.75 s (5.625s @ 30fps)
    "p-library": 169, // 18.75 - 24.375 s (5.625s @ 30fps)
    "p-out": 169,     // 35.625 - 41.25 s (5.625s @ 30fps)
    "p-pond": 113,    // 3.75s (2-bar) seamless loop @ 30fps
  });

  const SCENES = [];
  const addScene = (a, b, el, update) => SCENES.push({ a, b, el, update });
  const plate = (el, name) => {
    const e = vbox(el, 1920, 1080, name, "abs", "plates");
    e.style.background = "#000";
    return e;
  };
  const box2 = (el, w, h, html = "", css = "") => {
    const e = div(el, "abs", html, `width:${w}px;height:${h}px;${css}`);
    e._w = w; e._h = h;
    return e;
  };

  // Blurred 3D studio loop used underneath 2D Liquid Glass scenes
  const pond = el => {
    const wave = plate(el, "p-pond");
    return (t, a, o = 0.45) => {
      const k = o * prog(t, a, a + 0.35);
      P(wave, 960, 540, 1.04, k);
      setVid(wave, t - T0, 0, true);
      blur(wave, 7);
    };
  };

  // Supers (word/char blur-lift reveal)
  const CJK = /[㐀-鿿　-〿＀-￯]/;
  function sup(el, html, size = 50) {
    html = window.tr ? window.tr(html) : html;
    const e = div(el, "sup" + (CJK.test(html) ? " zh" : ""), "", `font-size:${size}px`);
    for (const part of html.split(/(<g>.*?<\/g>)/)) {
      if (!part) continue;
      const grey = part.startsWith("<g>"), text = part.replace(/<\/?g>/g, "");
      for (const w of text.match(/[㐀-鿿　-〿＀-￯]|[^\s㐀-鿿　-〿＀-￯]+\s*|\s+/g) ?? []) {
        const s = document.createElement("span");
        s.className = "w" + (grey ? " g" : "");
        s.textContent = w;
        e.appendChild(s);
      }
    }
    e._words = [...e.children];
    all.push(e);
    return e;
  }

  function showS(e, t, x, y, tin, tout, o = {}) {
    if (t < tin - 0.01 || t > tout + 0.6) { e.style.visibility = "hidden"; return; }
    P(e, x, y, 1, 1);
    const st = o.stagger ?? (CJK.test(e.textContent) ? 0.045 : 0.07);
    const dur = o.dur ?? 0.78, q = eInCubic(prog(t, tout, tout + 0.42));
    e._words.forEach((w, i) => {
      const p = eOutCubic(prog(t, tin + i * st, tin + i * st + dur));
      w.style.opacity = p * (1 - q);
      w.style.transform = `translateY(${((1 - p) * 16).toFixed(2)}px)`;
      const b = (1 - p) * 10 + q * 8;
      w.style.filter = b > 0.2 ? `blur(${b.toFixed(1)}px)` : "none";
    });
  }

  const LOW = 948, HIGH = 128;
  const scrim = (el, where = "bottom") =>
    box2(el, 1920, 420, "", `background:linear-gradient(${where === "bottom" ? "0deg" : "180deg"},rgba(0,0,0,.66),rgba(0,0,0,.28) 48%,transparent)`);
  const showScrim = (e, t, a, b, where = "bottom") =>
    P(e, 960, where === "bottom" ? 870 : 210, 1, prog(t, a - 0.25, a + 0.2) * (1 - prog(t, b, b + 0.35)));

  const enter = (t, a, b, k = 0.4) => ({
    p: spring(t - a, 1.6, 8),
    o: prog(t, a, a + 0.22) * (1 - prog(t, b - k, b)),
  });

  function island(el, w = 680) {
    const e = LG.surface(el, w, 78, 39);
    return (t, a, b, title, sub, right, ring) => {
      const { p, o } = enter(t, a, b);
      e.innerHTML = `<div style="display:flex;align-items:center;gap:14px;height:100%;padding:0 18px 0 14px">${LG.clipdenIcon(48, 0)}
        <div style="display:flex;flex-direction:column;gap:4px;min-width:0"><b style="font:600 18px/1 var(--display);white-space:nowrap">${tr(title)}</b><span style="font:400 14px/1 var(--ui);color:rgba(245,245,247,.62);white-space:nowrap">${tr(sub)}</span></div>
        <span style="margin-left:auto;display:flex;align-items:center;gap:10px;font:500 16px/1 var(--ui);color:rgba(245,245,247,.78);font-variant-numeric:tabular-nums">${right}${ring}</span></div>`;
      P(e, 960, 82 - (1 - Math.min(p, 1)) * 24, 0.94 + 0.06 * p, o);
    };
  }

  // ════ 0 · Hook (0.00s - 3.75s): Macro on 3D ClipDen Box, pulling back into the studio rotunda
  {
    const el = scene(), pl = plate(el, "p-hook"), sh = scrim(el);
    const l1 = sup(el, "素材散落各处？"), l2 = sup(el, "<g>让灵感，有个家。</g>");
    addScene(0, T0, el, t => {
      P(pl, 960, 540, 1, 1); setVid(pl, t, 0, false);
      showScrim(sh, t, 0.5, T0 - 0.15);
      showS(l1, t, 960, LOW - 34, 0.65, T0 - 0.35);
      showS(l2, t, 960, LOW + 30, 1.85, T0 - 0.35);
    });
  }

  // ════ 1 · Brand Reveal (3.75s - 7.50s, Bars 0..2): Box lid swings open -> ClipDen mark & wordmark land on beat
  {
    const el = scene(), pl = plate(el, "p-open"), sh = scrim(el);
    const hero = box2(el, 480, 260, `<div style="display:flex;flex-direction:column;align-items:center;gap:22px">
      ${LG.clipdenIcon(164, 1)}
      <div style="font:700 62px/1 var(--display);letter-spacing:-.03em;color:#fff;text-shadow:0 8px 32px rgba(0,0,0,.6)">ClipDen</div></div>`);
    const sweep = box2(el, 700, 300, "", "background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.32) 50%,transparent 65%);mix-blend-mode:overlay;border-radius:60px");
    const l1 = sup(el, "<g>Windows 视频素材库与悬浮收纳盒。</g>", 44);
    addScene(B(0), B(2), el, t => {
      const focus = eIO(prog(t, B(1) - 0.15, B(1.4)));
      P(pl, 960, 540, 1.0 + 0.03 * (1 - focus), lerp(0.58, 1.0, focus));
      setVid(pl, t - B(0), 0, false);
      blur(pl, 18 * (1 - focus));
      const s = spring(t - B(0), 1.5, 7.5), out = eIO(prog(t, B(1.2), B(1.85)));
      P(hero, 960, 440 - 30 * out, (0.76 + 0.24 * s) * (1 - 0.12 * out), clamp(s * 1.8) * (1 - out));
      P(sweep, lerp(520, 1400, prog(t, B(0) + 0.25, B(0) + 1.15)), 420, 1, prog(t, B(0) + 0.2, B(0) + 0.45) * (1 - prog(t, B(0) + 0.95, B(0) + 1.2)) * (1 - out));
      showScrim(sh, t, B(0) + 0.1, B(2) - 0.2);
      showS(l1, t, 960, LOW, B(0.35), B(2) - 0.35);
    });
  }

  // ════ 2 · Shift Quick Drop (7.50s - 13.125s, Bars 2..5): Hold Shift + drag clips into floating ClipDen box -> Dive card
  {
    const el = scene(), bg = pond(el), ed = edgeLayer(el);
    const clips = CDK.CLIPS.slice(0, 3).map((c, i) => {
      const e = LG.surface(el, 320, 178, 24);
      e.innerHTML = `<div style="padding:10px"><div style="height:112px;border-radius:16px;overflow:hidden;position:relative"><img src="${CDK.I(c.id)}" style="width:100%;height:100%;object-fit:cover"><span style="position:absolute;right:8px;bottom:8px;padding:2px 7px;border-radius:6px;background:rgba(0,0,0,.65);font-size:12px">${c.dur}</span></div>
        <div style="padding:10px 6px 0;font:600 15px/1 var(--display);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.file}</div></div>`;
      e._y = 330 + i * 210;
      e._edge = ed._add("#03DFEF", 2.4);
      return e;
    });
    const shiftPill = box2(el, 240, 64, `<div style="display:flex;align-items:center;justify-content:center;gap:10px"><span class="kbd" style="border:1px solid #03DFEF;box-shadow:0 0 18px rgba(3,223,239,.45)">Shift</span><span style="font:500 18px/1 var(--ui);color:rgba(245,245,247,.85)">+ 拖动</span></div>`);
    const dropBox = box2(el, 220, 220, `<img src="../assets/brand/drop-reference.png" style="width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 20px 40px rgba(3,223,239,.35))">`);
    const receipt = LG.surface(el, 220, 48, 24);
    receipt.innerHTML = `<div style="height:100%;display:flex;align-items:center;justify-content:center;gap:8px;font:600 16px/1 var(--ui);color:#5AD363">${LG.sym.check(18)}<span>${tr("已入库 3 个素材")}</span></div>`;
    const diveWin = box2(el, 760, 430);
    const l1 = sup(el, "按住 Shift，随手一拖。"), l2 = sup(el, "<g>松手，即刻收纳。</g>");

    const DROP_T = B(3.45), DIVE_IN = B(4.1);
    addScene(B(2), B(5), el, t => {
      bg(t, B(2), 0.44);
      const inP = eOutExpo(prog(t, B(2), B(2) + 0.45));
      const dropP = eIO(prog(t, DROP_T, DROP_T + 0.55));
      const transP = eIO(prog(t, DIVE_IN, B(4.95)));

      // Floating drop box pops up on the right, catches clips, then transitions to dive card
      const bx = lerp(1240, 960, transP), by = 540;
      const squash = t >= DROP_T + 0.4 ? 1 + 0.08 * Math.exp(-(t - DROP_T - 0.4) * 9) * Math.cos((t - DROP_T - 0.4) * 18) : 1;
      P(dropBox, bx, by + (1 - inP) * 40, (0.8 + 0.25 * inP) * squash * (1 - transP), inP * (1 - transP));
      P(shiftPill, 1240, 365, 1, inP * (1 - prog(t, DROP_T, DROP_T + 0.25)));
      const recS = spring(t - (DROP_T + 0.45), 2.1, 7.5);
      P(receipt, 1240 + 135, 420 - 15 * clamp(recS), 0.8 + 0.2 * clamp(recS), (t >= DROP_T + 0.45 ? clamp(recS * 2) : 0) * (1 - transP));

      clips.forEach((e, i) => {
        const st = spring(t - (B(2) + 0.08 * i), 2.0, 7.5);
        const fly = eIO(prog(t, B(2.6) + i * 0.22, B(3.2) + i * 0.22));
        const x = lerp(420, 1200, fly), y = lerp(e._y, 520, fly);
        P(e, x, y, (0.78 * (0.75 + 0.25 * st)) * (1 - 0.55 * fly), clamp(st * 1.8) * (1 - fly));
        e._edge._set(420 + 140, e._y, 1130, 520 + (i - 1) * 18, eOutCubic(prog(t, B(2.2) + i * 0.15, B(2.6) + i * 0.15)), (1 - fly) * 0.75);
      });

      // Dive card scales up to exact 1300/760 handoff size for Scene 3's 3D plate!
      const NODE_S = 1300 / 760;
      if (t >= DIVE_IN - 0.05) {
        diveWin.innerHTML = CDK.TEX["dive-card"]();
        P(diveWin, 960, 540, lerp(0.82, NODE_S, transP), transP);
      } else {
        diveWin.style.visibility = "hidden";
      }

      showS(l1, t, 960, HIGH - 30, B(2.15), DIVE_IN - 0.05);
      showS(l2, t, 960, HIGH + 34, B(3.05), DIVE_IN - 0.05);
    });
  }

  // ════ 3 · Dive Through Glass -> AI Vision Tagging (13.125s - 18.75s, Bars 5..8)
  {
    const el = scene(), pl = plate(el, "p-dive"), sh = scrim(el), I_ = island(el);
    const ghost = box2(el, 760, 430);
    const l1 = sup(el, "自动抽帧，看懂画面。"), l2 = sup(el, "<g>离线本地模型，或云端 API。</g>");
    addScene(B(5), B(8), el, t => {
      P(pl, 960, 540, 1, 1); setVid(pl, t - B(5), 0, false);
      ghost.innerHTML = t < B(5) + 0.25 ? CDK.TEX["dive-card"]() : "";
      P(ghost, 960, 540, 1300 / 760, 1 - prog(t, B(5), B(5) + 0.22));
      const pct = prog(t, B(5.3), B(7.8));
      I_(t, B(5.3), B(8), pct < 0.85 ? "正在抽帧与打标" : "生成标签与 AI 摘要", "本地开源模型 · qwen3-vl:2b",
        `${Math.min(6, Math.max(1, Math.ceil(pct * 6)))} / 6`,
        pct < 0.92 ? LG.sym.ring(28, pct, "#03DFEF") : LG.sym.check(28, "#5AD363"));
      showScrim(sh, t, B(5.5), B(8) - 0.2);
      showS(l1, t, 960, LOW - 34, B(5.6), B(8) - 0.35);
      showS(l2, t, 960, LOW + 30, B(6.4), B(8) - 0.35);
    });
  }

  // ════ 4 · Waterfall Library & Tag Mosaic (18.75s - 24.375s, Bars 8..11)
  {
    const el = scene(), pl = plate(el, "p-library"), sh = scrim(el), I_ = island(el);
    const l1 = sup(el, "瀑布流与标签镶嵌图。"), l2 = sup(el, "<g>画面、标签、AI 摘要，一眼即得。</g>");
    addScene(B(8), B(11), el, t => {
      P(pl, 960, 540, 1, 1); setVid(pl, t - B(8), 0, false);
      const step = t < B(9.5) ? "视频库" : "标签镶嵌图";
      I_(t, B(8.1), B(11), step, "ClipDen · SQLite FTS5", "128 clips", LG.sym.check(26, "#5AD363"));
      showScrim(sh, t, B(8.3), B(11) - 0.2);
      showS(l1, t, 960, LOW - 34, B(8.35), B(11) - 0.35);
      showS(l2, t, 960, LOW + 30, B(9.2), B(11) - 0.35);
    });
  }

  // ════ 5 · Instant Search & Asset Drawer -> Edit Timeline (24.375s - 30.00s, Bars 11..14)
  {
    const el = scene(), bg = pond(el), I_ = island(el);
    const drawer = box2(el, 440, 620);
    const tl = LG.surface(el, 880, 420, 34);
    const cursor = box2(el, 32, 32, LG.sym.cursor(30));
    const dragged = box2(el, 240, 134, `<div style="width:100%;height:100%;border-radius:16px;overflow:hidden;border:2px solid #03DFEF;box-shadow:0 20px 44px rgba(0,0,0,.65);position:relative"><img src="${CDK.I("c-sunset")}" style="width:100%;height:100%;object-fit:cover"><span style="position:absolute;left:8px;bottom:8px;padding:3px 8px;border-radius:999px;background:rgba(0,0,0,.7);font-size:12px;color:#fff">夕阳山脊航拍.mp4</span></div>`);
    const l1 = sup(el, "秒级检索，悬停预览。"), l2 = sup(el, "<g>从素材抽屉，直接拖进剪辑时间线。</g>");

    const DRAG0 = B(12.35), DROP1 = B(13.25);
    addScene(B(11), B(14), el, t => {
      bg(t, B(11), 0.44);
      const q = typed(tr("海边 日落"), t, B(11.2), B(12.0));
      drawer.innerHTML = CDK.drawerHTML(0, 1, q);
      const din = eOutExpo(prog(t, B(11), B(11) + 0.45)), out = prog(t, B(13.65), B(14));
      P(drawer, lerp(1520, 1360, din), 515, 0.94 + 0.06 * din, din * (1 - out));

      // NLE timeline card on left
      const snapped = t >= DROP1;
      const trackClips = snapped
        ? `<div style="width:200px;height:86px;border-radius:12px;overflow:hidden;border:1.5px solid #5AD363;position:relative"><img src="${CDK.I("c-sunset")}" style="width:100%;height:100%;object-fit:cover"><span style="position:absolute;left:8px;bottom:6px;font:600 12px/1 var(--ui);background:rgba(0,0,0,.65);padding:2px 6px;border-radius:5px">夕阳山脊航拍.mp4</span></div>
           <div style="width:170px;height:86px;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,.16);opacity:.85"><img src="${CDK.I("c-ocean")}" style="width:100%;height:100%;object-fit:cover"></div>`
        : `<div style="width:200px;height:86px;border-radius:12px;border:1.5px dashed rgba(3,223,239,.65);background:rgba(3,223,239,.08);display:flex;align-items:center;justify-content:center;color:#03DFEF;font-size:14px">Drop clip here</div>
           <div style="width:170px;height:86px;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,.16);opacity:.85"><img src="${CDK.I("c-ocean")}" style="width:100%;height:100%;object-fit:cover"></div>`;
      tl.innerHTML = `<div style="padding:22px 26px;height:100%;display:flex;flex-direction:column">
        <div style="display:flex;align-items:center;gap:10px">${LG.sym.film(22, "#5AD363")}<b style="font:600 20px/1 var(--display)">${tr("剪辑时间线")}</b>
          <span class="cap" style="margin-left:auto;height:28px;font-size:13px">${snapped ? LG.sym.check(15, "#5AD363") + " 00:18 · Original MP4" : "V1 Track"}</span></div>
        <div style="margin-top:18px;flex:1;border-radius:20px;background:rgba(6,10,14,.55);border:1px solid rgba(255,255,255,.08);padding:18px;display:flex;flex-direction:column;justify-content:center;gap:12px">
          <div style="display:flex;gap:10px;align-items:center">${trackClips}</div>
          <div style="height:26px;border-radius:8px;background:rgba(32,175,255,.15);border:1px solid rgba(32,175,255,.35);display:flex;align-items:center;padding:0 12px;font-size:12px;color:#8edbff">A1 · Ambient Score · 128 BPM</div>
        </div></div>`;
      P(tl, 640, 515 + (1 - din) * 30, 0.94 + 0.06 * din, din * (1 - out));

      // Dragging clip & cursor
      const dp = eIO(prog(t, DRAG0, DROP1));
      const cx = lerp(1280, 480, dp), cy = lerp(495, 515, dp) - Math.sin(Math.PI * dp) * 45;
      P(dragged, cx, cy, lerp(0.85, 0.92, dp), (t >= DRAG0 && t < DROP1) ? 0.96 : 0);
      P(cursor, cx + 22, cy + 20, 1, din * (1 - out));

      I_(t, B(11.1), B(14), "素材抽屉", "Ctrl+Shift+F8 · " + tr("拖出即本地原片"), snapped ? "Linked" : "Ready", snapped ? LG.sym.check(26, "#5AD363") : LG.sym.dot("#03DFEF", 10));
      showS(l1, t, 960, LOW - 34, B(11.3), B(14) - 0.35);
      showS(l2, t, 960, LOW + 30, B(12.2), B(14) - 0.35);
    });
  }

  // ════ 6 · Relink & Local-First Craft (30.00s - 35.625s, Bars 14..17): Musical breath -> 3 glass feature cards
  {
    const el = scene(), bg = pond(el);
    const FEATS = [
      { title: "原路径记录 · 零冗余拷贝", sub: "仅索引本地 SQLite，不占双倍空间", icon: LG.sym.film(30, "#5AD363"), badge: "0 B 额外占用" },
      { title: "一键重新关联", sub: "支持 Everything 与 Windows Search", icon: LG.sym.link(30, "#20AFFF"), badge: "秒级找回原片" },
      { title: "打标详细度与双语", sub: "简略 / 丰富 / 最详细 · 中英自动适配", icon: LG.sym.brain(30, "#03DFEF"), badge: "本地 / 云端可选" },
    ];
    const cards = FEATS.map(f => {
      const c = LG.surface(el, 500, 320, 34);
      c.innerHTML = `<div style="padding:32px;height:100%;display:flex;flex-direction:column;justify-content:space-between">
        <div style="display:flex;align-items:center;justify-content:space-between"><div class="tile" style="width:58px;height:58px;background:rgba(255,255,255,.08)">${f.icon}</div><span class="cap">${f.badge}</span></div>
        <div><div style="font:600 26px/1.25 var(--display);color:#fff">${tr(f.title)}</div><div style="font:400 17px/1.45 var(--ui);color:rgba(245,245,247,.68);margin-top:10px">${tr(f.sub)}</div></div>
      </div>`;
      return c;
    });
    const l1 = sup(el, "原文件移动了？"), l2 = sup(el, "<g>一键重新关联，标签和封面都在。</g>");
    addScene(B(14), B(17), el, t => {
      bg(t, B(14), 0.38);
      const out = prog(t, B(16.65), B(17));
      cards.forEach((c, i) => {
        const s = spring(t - (B(14) + 0.12 * i), 1.8, 7.8);
        const x = 960 + (i - 1) * 540, y = 475 + (1 - clamp(s)) * 38;
        P(c, x, y, 0.92 + 0.08 * clamp(s), clamp(s * 1.8) * (1 - out), `perspective(1400px) rotateY(${(i - 1) * -6}deg)`);
      });
      showS(l1, t, 960, LOW - 34, B(14.3), B(17) - 0.35);
      showS(l2, t, 960, LOW + 30, B(15.1), B(17) - 0.35);
    });
  }

  // ════ 7 · Pull-Out Canvas (35.625s - 41.25s, Bars 17..20): Full 3D ecosystem around the glowing ClipDen box
  {
    const el = scene(), pl = plate(el, "p-out"), sh = scrim(el);
    const l1 = sup(el, "从收进第一段素材，到剪进最后一条时间线。", 44);
    const l2 = sup(el, "<g>轻巧、离线、顺手。</g>", 48);
    addScene(B(17), B(20), el, t => {
      P(pl, 960, 540, 1, 1); setVid(pl, t - B(17), 0, false);
      showScrim(sh, t, B(17.2), B(20) - 0.2);
      showS(l1, t, 960, LOW - 34, B(17.4), B(20) - 0.35);
      showS(l2, t, 960, LOW + 30, B(18.6), B(20) - 0.35);
    });
  }

  // ════ 8 · Finale End Card (41.25s - 45.00s, Bars 20..22)
  {
    const el = scene(), bg = pond(el);
    const mark = box2(el, 180, 180, LG.clipdenIcon(168, 1));
    const title = box2(el, 600, 110, `<div style="font:700 84px/1 var(--display);letter-spacing:-.035em;text-align:center;background:linear-gradient(180deg,#fff 20%,#bceeff);-webkit-background-clip:text;color:transparent">ClipDen</div>`);
    const sub = sup(el, "你的 Windows 视频素材库与悬浮收纳盒", 32);
    const tag = sup(el, "<g>本地优先 · AI 智能打标 · 即拖即用</g>", 23);
    addScene(B(20), window.DURATION + 1, el, t => {
      const fadeOut = 1 - prog(t, B(21.4), B(22));
      bg(t, B(20), 0.28 * fadeOut);
      const li = eOutExpo(prog(t, B(20.1), B(20.9)));
      const ti = eOutExpo(prog(t, B(20.25), B(21.1)));
      P(mark, 960, 355 + (1 - li) * 20, 0.88 + 0.12 * li, li); blur(mark, (1 - li) * 10);
      P(title, 960, 495 + (1 - ti) * 16, 0.94 + 0.06 * ti, ti); blur(title, (1 - ti) * 8);
      showS(sub, t, 960, 598, B(20.45), 999);
      showS(tag, t, 960, 654, B(20.75), 999);
    });
  }

  // ════ Master Render Driver
  const fade = document.getElementById("fade");
  let ready = false;
  window.READY = (async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }))));
    for (const s of SCENES) s.el.style.display = "block";
    measureAll();
    for (const s of SCENES) s.el.style.display = "none";
    ready = true;
  })();

  window.render = async t => {
    window.__T = t;
    if (!ready) await window.READY;
    pending.length = 0;
    for (const s of SCENES) {
      const on = t >= s.a && t < s.b;
      s.el.style.display = on ? "block" : "none";
      if (on) s.update(t);
    }
    drawAtmo(t, t >= B(20) ? 0.55 : 0.0);
    drawGrain(t);
    fade.style.opacity = Math.max(1 - prog(t, 0, 0.35), prog(t, window.DURATION - 0.9, window.DURATION - 0.05));
    await Promise.all(pending);
  };
}
