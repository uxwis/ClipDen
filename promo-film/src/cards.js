// ClipDen Liquid Glass UI cards & 3D texture studio templates (shared by 2D scenes and Blender 3D slabs).
"use strict";
const CDK = (() => {
  const GREEN = "#5AD363", CYAN = "#03DFEF", BLUE = "#20AFFF";
  const I = name => `../assets/clips/${name}/0001.jpg`;
  const tex = () => document.body.classList.contains("tex");
  const glass = (w, h, r, inner, css = "", o = {}) =>
    `<div class="lg ${o.cls ?? ""}" style="width:${w}px;height:${h}px;--r:${r}px;position:relative;${tex() ? "" : `backdrop-filter:${LG.backdrop(w, h, r, o.blur ?? 22)};`}${css}">${inner}</div>`;

  const CLIPS = [
    { id: "c-sunset", file: "夕阳山脊航拍.mp4", dur: "00:18", tags: ["航拍", "日落", "山脊"], c: "#5AD363", sum: "黄金时段无人机高空掠过层叠山脊，暖橙逆光穿透薄雾。" },
    { id: "c-neon", file: "雨夜霓虹街景.mov", dur: "00:12", tags: ["赛博", "雨夜", "霓虹"], c: "#03DFEF", sum: "潮湿柏油路面反射青色与珊瑚红灯箱，斜雨穿过虚化光斑。" },
    { id: "c-ocean", file: "深海浪涌慢镜.mp4", dur: "00:24", tags: ["海洋", "慢动作", "月光"], c: "#20AFFF", sum: "深蓝海浪在微弱月色下缓慢起伏，浪尖泛起冷青色反光。" },
    { id: "c-studio", file: "极简光影建筑.mp4", dur: "00:15", tags: ["极简", "建筑", "光影"], c: "#5AD363", sum: "倾斜百叶窗将暖阳切割为几何条纹，缓缓扫过素混凝土墙面。" },
    { id: "c-aurora", file: "极光星空延时.mp4", dur: "00:30", tags: ["极光", "星空", "延时"], c: "#03DFEF", sum: "翡翠与青色极光幕帘在夜空舞动，下方为暗色雪山剪影。" },
    { id: "c-macro", file: "流体折射微距.mov", dur: "00:09", tags: ["微距", "玻璃", "折射"], c: "#20AFFF", sum: "透明玻璃曲面折射出流动的蓝绿焦散波纹，质感通透。" },
  ];

  // Brand-colored tag pill (matches ClipDen's green/cyan/blue tag palette)
  const tagPill = (txt, color = CYAN) =>
    `<span class="tag-pill" style="background:color-mix(in srgb,${color} 18%,rgba(12,18,24,.7));color:${color};border:1px solid color-mix(in srgb,${color} 42%,transparent)">${txt}</span>`;

  // Status capsule
  const STATUS = {
    ready: () => `<span class="cap dim">${LG.sym.dot("rgba(245,245,247,.55)", 7)}${tr("就绪")}</span>`,
    running: t => `<span class="cap">${LG.sym.spin(16, t ?? 0, CYAN)}${tr("正在抽帧与打标")}</span>`,
    done: () => `<span class="cap">${LG.sym.check(17, GREEN)}${tr("离线完成 · 8 个标签")}</span>`,
  };

  function agentCard(o) {
    const live = o.live ?? -1;
    const steps = (o.lines ?? []).map((l, i) =>
      `<div class="row" style="height:34px;gap:12px;font-size:19px;color:${i === live ? "#fff" : "rgba(245,245,247,.88)"}">${i === live ? LG.sym.spin(21, o.t ?? 0, CYAN) : LG.sym.check(21, GREEN)}${tr(l)}</div>`
    ).join("");
    const chips = (o.chips ?? []).map(c =>
      `<span class="cap" style="height:34px;padding:0 12px 0 5px;margin:2px 4px;font-size:15px"><img src="${I(c.id)}" style="width:24px;height:24px;border-radius:7px;object-fit:cover">${c.file}</span>`
    ).join("");
    const body = `<div style="padding:26px 28px 0;display:flex;align-items:center;gap:14px">${LG.clipdenIcon(52, 1)}
        <div style="display:flex;flex-direction:column;gap:4px"><b style="font:600 22px/1 var(--display)">${o.title}</b><span style="font:400 15px/1 var(--ui);color:rgba(245,245,247,.58)">${tr(o.sub)}</span></div>
        <span style="margin-left:auto">${STATUS[o.status ?? "ready"](o.t)}</span></div>
      <div style="padding:18px 28px 0;font:500 24px/1.38 var(--display);color:#F5F5F7">${tr(o.headline)}${chips ? `<div style="margin-top:8px">${chips}</div>` : ""}</div>
      <div style="padding:14px 28px 0;display:flex;flex-direction:column;gap:3px">${steps}</div>
      <div style="position:absolute;left:28px;right:28px;bottom:0;height:60px;display:flex;align-items:center;gap:10px;border-top:.6px solid rgba(255,255,255,.12);font:400 15px/1 var(--ui);color:rgba(245,245,247,.55)">
        ${o.footIcon ?? LG.sym.brain(18, CYAN)}<span>${tr(o.foot ?? "Local SQLite · FFmpeg · Ollama")}</span>
        <span style="margin-left:auto;font-variant-numeric:tabular-nums;color:rgba(245,245,247,.8)">${o.right ?? ""}</span></div>`;
    return glass(760, 430, 44, body);
  }

  // Voronoi Tag Mosaic (exact polygon clipping logic from desktop/ui/tag-mosaic.js)
  function tagMosaicHTML(w = 680, h = 760) {
    const sites = [
      { tag: "航拍日落", n: 24, x: 0.56, y: 0.34, wt: 0.045, bg: "linear-gradient(145deg,#12353d,#0c2233)", stroke: CYAN, col: "#d9fbff" },
      { tag: "雨夜霓虹", n: 18, x: 0.24, y: 0.24, wt: 0.025, bg: "linear-gradient(145deg,#112d28,#0b1e24)", stroke: GREEN, col: "#ddffe0" },
      { tag: "深海慢镜", n: 15, x: 0.78, y: 0.64, wt: 0.018, bg: "linear-gradient(145deg,#0f2a42,#0b1b2d)", stroke: BLUE, col: "#d8f0ff" },
      { tag: "极光延时", n: 12, x: 0.28, y: 0.68, wt: 0.012, bg: "linear-gradient(145deg,#133633,#0a2029)", stroke: CYAN, col: "#d9fbff" },
      { tag: "极简光影", n: 9,  x: 0.80, y: 0.22, wt: 0.005, bg: "linear-gradient(145deg,#143025,#0e2226)", stroke: GREEN, col: "#e0ffe3" },
      { tag: "流体折射", n: 7,  x: 0.54, y: 0.80, wt: 0.002, bg: "linear-gradient(145deg,#13273d,#0a1726)", stroke: BLUE, col: "#d8f0ff" },
      { tag: "城市建筑", n: 5,  x: 0.14, y: 0.48, wt: 0.0,   bg: "linear-gradient(145deg,#162630,#0d1822)", stroke: "#5a8ca3", col: "#cde4ee" },
    ];
    const pts = sites.map(s => ({ ...s, px: s.x * w, py: s.y * h, w2: s.wt * w * h }));
    const gutter = 5;
    const clipPoly = (poly, site, nb) => {
      const dx = nb.px - site.px, dy = nb.py - site.py;
      const edge = (dx * (nb.px + site.px) + dy * (nb.py + site.py) + site.w2 - nb.w2) / 2 - gutter * Math.hypot(dx, dy);
      const sd = p => p.x * dx + p.y * dy - edge;
      const out = [];
      let prev = poly[poly.length - 1], pd = sd(prev);
      for (const p of poly) {
        const d = sd(p);
        if ((pd <= 0) !== (d <= 0)) {
          const t = pd / (pd - d);
          out.push({ x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t });
        }
        if (d <= 0) out.push(p);
        prev = p; pd = d;
      }
      return out;
    };
    const svgs = pts.map((s, idx) => {
      let poly = [{ x: 16, y: 16 }, { x: w - 16, y: 16 }, { x: w - 16, y: h - 16 }, { x: 16, y: h - 16 }];
      pts.forEach((nb, j) => { if (j !== idx && poly.length) poly = clipPoly(poly, s, nb); });
      if (poly.length < 3) return "";
      const path = poly.map((p, k) => {
        const prev = poly[(k + poly.length - 1) % poly.length], next = poly[(k + 1) % poly.length];
        const cut = (a, b) => {
          const f = Math.min(0.32, 26 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)));
          return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        };
        const c1 = cut(p, prev), c2 = cut(p, next);
        return `${k ? "L" : "M"}${c1.x.toFixed(1)},${c1.y.toFixed(1)} Q${p.x.toFixed(1)},${p.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)}`;
      }).join(" ") + " Z";
      const cx = poly.reduce((a, b) => a + b.x, 0) / poly.length;
      const cy = poly.reduce((a, b) => a + b.y, 0) / poly.length;
      return `<g>
        <path d="${path}" fill="url(#mg${idx})" stroke="${s.stroke}" stroke-opacity="0.55" stroke-width="1.6"/>
        <text x="${cx.toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="middle" fill="${s.col}" font-size="${idx === 0 ? 28 : 21}" font-weight="600" font-family="Inter Display,PingFang SC,sans-serif">${s.tag}</text>
        <text x="${cx.toFixed(1)}" y="${(cy + 22).toFixed(1)}" text-anchor="middle" fill="rgba(245,245,247,.58)" font-size="14" font-family="Inter UI,sans-serif">${s.n} clips</text>
      </g>`;
    }).join("");
    const defs = pts.map((s, i) => `<linearGradient id="mg${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${s.stroke}" stop-opacity="0.22"/><stop offset="100%" stop-color="#0b151e" stop-opacity="0.88"/></linearGradient>`).join("");
    return `<div style="width:${w}px;height:${h}px;background:rgba(13,19,25,.92);border-radius:26px;overflow:hidden;border:1px solid rgba(255,255,255,.12);position:relative">
      <div style="padding:20px 24px 0;display:flex;justify-content:space-between;align-items:center">
        <span style="font:600 18px/1 var(--display);color:#fff">${tr("标签镶嵌图")}</span>
        <span style="font:500 13px/1 var(--ui);color:${CYAN}">7 tags · 100% tagged</span>
      </div>
      <svg width="${w}" height="${h - 48}" viewBox="0 0 ${w} ${h - 48}" style="display:block;margin-top:4px"><defs>${defs}</defs>${svgs}</svg>
    </div>`;
  }

  // Main ClipDen Waterfall Library UI (1280x800)
  function libraryPageHTML() {
    const cards = CLIPS.map(c => `<div style="border-radius:14px;overflow:hidden;background:#26292e;border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column">
      <div style="position:relative;aspect-ratio:16/9;overflow:hidden"><img src="${I(c.id)}" style="width:100%;height:100%;object-fit:cover;display:block">
        <span style="position:absolute;right:8px;bottom:8px;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.65);font:500 11px/1 var(--ui);color:#fff">${c.dur}</span></div>
      <div style="padding:10px 12px"><div style="font:600 14px/1.2 var(--display);color:#f2f3f5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.file}</div>
        <div style="display:flex;gap:5px;margin-top:7px;flex-wrap:wrap">${c.tags.map((tg, k) => tagPill(tg, [GREEN, CYAN, BLUE][k % 3])).join("")}</div></div></div>`).join("");
    return `<div style="width:1280px;height:800px;background:#1a1c1f;color:#efefed;border-radius:26px;overflow:hidden;border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;font-family:var(--ui)">
      <div style="height:56px;padding:0 24px;display:flex;align-items:center;border-bottom:1px solid rgba(255,255,255,.08);background:#16181b">
        <div style="display:flex;align-items:center;gap:10px">${LG.PEBBLES_SVG(24, false)}<b style="font:600 16px/1 var(--display)">ClipDen</b>
          <span style="margin-left:10px;padding:5px 12px;border-radius:8px;background:#272a2f;font-size:13px;color:#d6dadf">${tr("视频库")}</span></div>
        <div style="margin:0 auto;width:420px;height:34px;border-radius:999px;background:#25272b;border:1px solid rgba(255,255,255,.1);display:flex;align-items:center;gap:8px;padding:0 14px;color:rgba(255,255,255,.5);font-size:13px">${LG.sym.search(14)}<span>${tr("搜索文件名、标签或摘要…")}</span></div>
        <div style="display:flex;gap:8px"><span class="cap" style="height:28px;font-size:12px;background:rgba(90,211,99,.14);color:${GREEN}">${LG.sym.dot(GREEN, 6)}Ollama Ready</span></div>
      </div>
      <div style="flex:1;display:grid;grid-template-columns:1fr 310px;min-height:0">
        <div style="padding:20px 24px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;align-content:start">${cards}</div>
        <div style="border-left:1px solid rgba(255,255,255,.08);background:#17191d;padding:20px">
          <div style="border-radius:12px;overflow:hidden;aspect-ratio:16/9;position:relative"><img src="${I("c-sunset")}" style="width:100%;height:100%;object-fit:cover"></div>
          <div style="font:600 16px/1.3 var(--display);margin-top:14px">夕阳山脊航拍.mp4</div>
          <div style="font-size:12px;color:rgba(255,255,255,.5);margin-top:4px">1920×1080 · 60 fps · 00:18</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">${["航拍", "日落", "山脊", "黄金时段", "薄雾"].map((tg, k) => tagPill(tg, [GREEN, CYAN, BLUE][k % 3])).join("")}</div>
          <div style="margin-top:16px;padding:12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07)">
            <div style="font:600 12px/1 var(--ui);color:${CYAN};margin-bottom:6px">AI 摘要</div>
            <div style="font:400 13px/1.55 var(--ui);color:rgba(255,255,255,.82)">黄金时段无人机高空掠过层叠山脊，暖橙逆光穿透薄雾，镜头平稳推进。</div>
          </div>
        </div>
      </div>
    </div>`;
  }

  // Asset Drawer (faithful to desktop/ui/asset-drawer.css)
  function drawerHTML(activeIdx = 0, hoverProgress = 0, query = "海边 日落") {
    const items = CLIPS.slice(0, 4).map((c, i) => {
      const act = i === activeIdx;
      return `<div style="display:grid;grid-template-columns:112px 1fr;gap:12px;align-items:center;padding:8px;border-radius:12px;border:1px solid ${act ? "#4a7486" : "#293b46"};background:${act ? "#213743" : "#1c2b36"}">
        <div style="position:relative;aspect-ratio:16/9;border-radius:8px;overflow:hidden;${act ? `box-shadow:0 0 0 1.5px ${CYAN}` : ""}">
          <img src="${I(c.id)}" style="width:100%;height:100%;object-fit:cover;display:block">
          ${act ? `<span style="position:absolute;left:5px;top:5px;padding:2px 6px;border-radius:999px;background:rgba(0,0,0,.65);color:${CYAN};font:600 10px/1 var(--ui)">LIVE</span>` : ""}
        </div>
        <div style="min-width:0"><div style="font:600 15px/1.2 var(--display);color:#edf6f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.file}</div>
          <div style="font:400 12px/1.3 var(--ui);color:#abceb8;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.tags.join(" · ")}</div></div>
      </div>`;
    }).join("");
    return glass(440, 620, 32, `<div style="height:100%;border-radius:inherit;overflow:hidden;background:radial-gradient(ellipse 90% 220px at 0 0,rgba(32,175,255,.16),transparent),radial-gradient(ellipse 75% 180px at 100% 0,rgba(90,211,99,.12),transparent),rgba(19,29,37,.88);padding:20px;display:flex;flex-direction:column;gap:14px">
      <div style="display:flex;align-items:center;gap:10px">${LG.PEBBLES_SVG(26, false)}<b style="font:600 18px/1 var(--display)">${tr("素材抽屉")}</b>
        <span class="kbd" style="margin-left:auto;font-size:12px;padding:4px 9px">Ctrl+Shift+F8</span></div>
      <div style="height:40px;border-radius:10px;border:1px solid ${BLUE};background:#101b24;padding:0 12px;display:flex;align-items:center;gap:8px;font-size:14px;color:#edf6f9;box-shadow:0 0 0 2px rgba(32,175,255,.16)">${LG.sym.search(15, CYAN)}<span>${query}</span></div>
      <div style="display:flex;flex-direction:column;gap:8px">${items}</div>
      <div style="margin-top:auto;padding-top:10px;border-top:1px solid rgba(255,255,255,.08);display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#a5b9c4">
        <span>${tr("拖出即本地原片")}</span><span style="color:${GREEN}">Ready</span></div>
    </div>`);
  }

  // Textures rendered to cc-film/tex/*.png for Blender 3D slabs
  const TEX = {
    "clipden-pebbles": () => `<div style="width:1024px;height:1024px;display:flex;align-items:center;justify-content:center;background:transparent">${LG.PEBBLES_SVG(1024, false)}</div>`,
    "card-drop": () => agentCard({
      title: "ClipDen · " + tr("快捷收纳"), sub: "Shift + Drag · Floating Drop Box", status: "done",
      headline: tr("已收纳 3 个视频"), chips: CLIPS.slice(0, 3),
      lines: ["夕阳山脊航拍.mp4", "雨夜霓虹街景.mov", "极光星空延时.mp4"],
      foot: "Local SQLite · Path Linked", right: "00:01",
    }),
    "dive-card": () => agentCard({
      title: "ClipDen · AI Vision", sub: tr("本地开源模型 · qwen3-vl:2b"), status: "running", t: 0.35,
      headline: tr("正在分析 6 个采样帧"), chips: [CLIPS[0]],
      lines: ["已抽取 6 个关键帧 (FFmpeg)", "正在生成中文标签与 AI 摘要"], live: 1,
      foot: "Offline Ollama · GPU Accelerated", right: "6 / 6",
    }),
    "done-vision": () => agentCard({
      title: "ClipDen · AI Vision", sub: tr("本地开源模型 · qwen3-vl:2b"), status: "done",
      headline: tr("生成标签与 AI 摘要"), chips: [CLIPS[0]],
      lines: ["FFmpeg 抽帧完成 · 6 frames", "标签: 航拍 · 日落 · 山脊 · 薄雾", "AI 摘要已写入本地索引"],
      foot: "Offline Ollama · Zero Cloud Upload", right: "1.4 s",
    }),
    "done-relink": () => agentCard({
      title: "ClipDen · " + tr("一键重新关联"), sub: tr("支持 Everything 与 Windows Search"), status: "done",
      headline: tr("原路径记录 · 零冗余拷贝"),
      lines: ["仅索引原路径，不占双倍硬盘", "文件移动后按文件名与大小秒级找回", "保留全部封面、标签与 AI 摘要"],
      foot: "Everything es.exe + Windows Search", right: "100%",
      footIcon: LG.sym.link(18, BLUE),
    }),
    "ui-library": () => libraryPageHTML(),
    "ui-mosaic": () => tagMosaicHTML(680, 760),
    "ui-drawer": () => drawerHTML(0, 1, "日落 航拍"),
    "check": () => `<svg width="200" height="200" viewBox="0 0 200 200" style="display:block"><defs><filter id="gw" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter></defs>
      <circle cx="100" cy="100" r="92" fill="rgba(8,14,18,.68)" stroke="rgba(255,255,255,.55)" stroke-width="2.5"/>
      <path d="M60 103 L88 130 L141 72" fill="none" stroke="#5AD363" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" filter="url(#gw)"/>
      <path d="M60 103 L88 130 L141 72" fill="none" stroke="#85F590" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    ...Object.fromEntries(CLIPS.map(c => [`frame-${c.id.slice(2)}`, () => `<div style="width:640px;height:400px;border-radius:28px;overflow:hidden;background:#0c1218;border:1.5px solid rgba(255,255,255,.2);position:relative">
      <img src="${I(c.id)}" style="width:100%;height:100%;object-fit:cover;display:block">
      <div style="position:absolute;inset:0;background:linear-gradient(180deg,transparent 55%,rgba(4,10,16,.88))"></div>
      <div style="position:absolute;left:18px;right:18px;bottom:16px;display:flex;align-items:center;justify-content:space-between">
        <b style="font:600 18px/1 var(--display);color:#fff">${c.file}</b>
        <span style="display:flex;gap:6px">${c.tags.slice(0, 2).map(tg => `<span style="padding:4px 10px;border-radius:999px;background:rgba(3,223,239,.22);border:1px solid rgba(3,223,239,.6);color:#9bf7ff;font:600 13px/1 var(--ui)">${tg}</span>`).join("")}</span>
      </div></div>`])),
  };

  return { GREEN, CYAN, BLUE, CLIPS, I, tagPill, glass, agentCard, tagMosaicHTML, libraryPageHTML, drawerHTML, TEX };
})();
