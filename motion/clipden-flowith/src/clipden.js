"use strict";

const stage = document.querySelector("#stage");
const plate = document.querySelector("#plate");
const black = document.querySelector("#black");
const params = new URLSearchParams(location.search);
const byId = id => document.getElementById(id);
const clip = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const phase = (t, begin, end) => clip((t - begin) / (end - begin));
const ease = p => p * p * (3 - 2 * p);
const out = p => 1 - (1 - p) ** 3;
const mix = (a, b, p) => a + (b - a) * p;
const select = (shot, selector) => byId(shot).querySelector(selector);

function fillViewport() {
  const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `scale(${scale})`;
  stage.style.left = `${(innerWidth - 1920 * scale) / 2}px`;
  stage.style.top = `${(innerHeight - 1080 * scale) / 2}px`;
}
addEventListener("resize", fillViewport);
fillViewport();

function arrive(element, t, start, duration = 0.48, distance = 42) {
  const p = out(phase(t, start, start + duration));
  element.style.opacity = p;
  element.style.transform = `translateY(${(1 - p) * distance}px)`;
}

const actions = {
  archive(t) {
    arrive(select("archive", ".wordmark"), t, 0.22, 0.52, 12);
    arrive(select("archive", "h1 span:first-child"), t, 0.47);
    arrive(select("archive", "h1 span:last-child"), t, 0.78);
  },
  scan(t) {
    arrive(select("scan", "h2 span:first-child"), t, 0.10);
    arrive(select("scan", "h2 span:last-child"), t, 0.30);
    arrive(select("scan", "p"), t, 0.70, 0.50, 19);
    byId("scan").querySelectorAll(".tags span").forEach((tag, i) => arrive(tag, t, 1.44 + 0.22 * i, 0.38, 14));
    arrive(select("scan", ".summary"), t, 2.18, 0.48, 16);
  },
  search(t) {
    arrive(select("search", "h2 span:first-child"), t, 0.22);
    arrive(select("search", "h2 span:last-child"), t, 0.43);
    arrive(select("search", "p"), t, 0.73, 0.48, 20);
    arrive(select("search", ".library"), t, 0.06, 0.71, 58);
    byId("query").textContent = t >= 1.21 ? "日出" : t >= 0.94 ? "日" : "";
    byId("caret").style.opacity = t < 1.45 ? 1 : 0;
    const resolved = out(phase(t, 1.30, 1.76));
    const adjacent = select("search", ".unfiltered");
    adjacent.style.opacity = 0.86 * (1 - resolved);
    adjacent.style.transform = `translateX(${resolved * 26}px)`;
    const hit = select("search", ".matches");
    hit.style.transformOrigin = "top left";
    hit.style.transform = `scale(${mix(0.91, 1.04, resolved)})`;
  },
  edit(t) {
    arrive(select("edit", "h2 span"), t, 0.12);
    arrive(select("edit", "p"), t, 0.50, 0.50, 20);
    arrive(select("edit", ".timeline"), t, 0.25, 0.62, 60);
    const drawer = select("edit", ".drawer");
    arrive(drawer, t, 0.48, 0.54, 37);
    if (t > 2.52) {
      const closing = ease(phase(t, 2.52, 2.93));
      drawer.style.opacity = 1 - closing;
      drawer.style.transform = `translateY(${-24 * closing}px)`;
    }
    const move = ease(phase(t, 1.43, 2.52));
    const lift = Math.sin(Math.PI * move);
    const x = mix(1222, 702, move);
    const y = mix(347, 748, move) - 135 * lift;
    const item = select("edit", ".draggable");
    item.style.width = `${mix(498, 432, move)}px`;
    item.style.height = `${mix(124, 60, move)}px`;
    item.style.left = `${x}px`;
    item.style.top = `${y}px`;
    item.style.opacity = out(phase(t, 0.53, 0.98));
    item.style.transform = `rotate(${-7 * lift}deg)`;
    const cursor = select("edit", ".cursor");
    cursor.style.left = `${x + 193}px`;
    cursor.style.top = `${y + mix(66, 33, move)}px`;
    cursor.style.opacity = out(phase(t, 1.11, 1.39)) * (1 - phase(t, 2.52, 2.81));
  },
  brand(t) {
    arrive(select("brand", ".logo"), t, 0.04, 0.50, 20);
    arrive(select("brand", "h2 span"), t, 0.16, 0.62, 37);
    arrive(select("brand", "p"), t, 0.47, 0.60, 22);
    arrive(select("brand", ".site"), t, 0.81, 0.60, 20);
  },
};

let previousId;
let previousPlate;
window.READY = (async () => {
  const response = await fetch("../film.json");
  if (!response.ok) throw new Error(`Could not load film.json: ${response.status}`);
  const { fps, bpm, beatsPerShot, shots } = await response.json();
  const shotSeconds = 60 / bpm * beatsPerShot;
  const count = Math.round(shotSeconds * fps);
  window.DURATION = shots.length * shotSeconds;
  await Promise.all([document.fonts.ready, ...[...stage.querySelectorAll("img:not(#plate)")].map(img => img.decode())]);

  window.render = async t => {
    // Like Flowith engine.js, lock the 3D plate and cut to the output frame centre.
    const tc = clip(window.__TC ?? t, 0, window.DURATION - 1 / fps);
    const index = Math.floor((tc + 1e-6) / shotSeconds);
    const id = shots[index];
    const localCentre = tc - index * shotSeconds;
    const local = clip(t - index * shotSeconds, 0, shotSeconds);
    const frame = clip(Math.floor(localCentre * fps + 1e-4), 0, count - 1);
    const folder = params.get("plateFolder") || "../assets/frames";
    const filename = `${folder}/${id}/${String(frame).padStart(4, "0")}.jpg`;
    if (previousId !== id) {
      if (previousId) byId(previousId).classList.remove("active");
      byId(id).classList.add("active");
      previousId = id;
    }
    actions[id](local);
    black.style.opacity = 1 - ease(phase(t, 0, 0.27));
    if (filename !== previousPlate) {
      plate.src = filename;
      await plate.decode();
      previousPlate = filename;
    }
  };

  if (params.has("preview")) {
    const start = performance.now();
    async function next(now) {
      await window.render(((now - start) / 1000) % window.DURATION);
      requestAnimationFrame(next);
    }
    requestAnimationFrame(next);
  }
})();
