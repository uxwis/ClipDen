"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { setTimeout: pause } = require("node:timers/promises");
const { app, BrowserWindow, dialog } = require("electron");
const { Library } = require("../../src/library");
const { mediaTools } = require("../../src/media");
const search = require("../../src/relink-search");

const [directory] = process.argv.slice(2);
const profile = path.join(directory, "profile");
const media = path.join(directory, "media");
const name = "树林.晨雾.webm";
const original = path.join(directory, "old", name);
const analysis = { summary: "清晨的树林", tags: ["树林", "雾"] };
const thumbnail = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOEAAAAASUVORK5CYII=", "base64");

app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = profile;
app.disableHardwareAcceleration();
fs.mkdirSync(profile);

function createCandidate(folder, content, filename = name) {
  const parent = path.join(media, folder);
  fs.mkdirSync(parent, { recursive: true });
  const file = path.join(parent, filename);
  fs.writeFileSync(file, content);
  return fs.realpathSync.native(file);
}

const sample = path.join(directory, "sample.webm");
execFileSync(mediaTools(false).ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=64x48:rate=4",
  "-t", "1", "-c:v", "libvpx", sample], { windowsHide: true });
const video = fs.readFileSync(sample);
const moved = createCandidate("moved", video);
const transient = createCandidate("transient", Buffer.alloc(video.length));
createCandidate("other", "different size");
const renamed = createCandidate("renamed", video, "最终导出.webm");
const size = fs.statSync(moved).size;
const library = new Library(path.join(profile, "library.sqlite"));
library.saveSetting("shiftDrop", false);
library.saveSetting("visionSource", "cloud");
const { lastInsertRowid: id } = library.db.prepare(`INSERT INTO items
  (path, path_key, name, size, mtime, state, duration, thumbnail, analysis, queued_at, updated_at)
  VALUES (?, ?, ?, ?, 0, 'done', 1, ?, ?, 0, 0)`)
  .run(original, original.toLowerCase(), name, size, thumbnail, JSON.stringify(analysis));
library.close();

let chooserCalls = 0;
dialog.showOpenDialog = async () => {
  chooserCalls++;
  return { canceled: true, filePaths: [] };
};
let pendingSignal;
let holdIndex = true;
let slowQuickSearch = false;
function waitForAbort(signal) {
  return signal.aborted ? Promise.resolve() : new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
}
const searchFiles = search.searchRelinkCandidates;
search.searchRelinkCandidates = async (item, options) => {
  pendingSignal = options.signal;
  // Matches from the directory walk should appear while the independent index is still busy.
  const indexSearch = holdIndex || (slowQuickSearch && options.timeLimitMs)
    ? async (_, signal) => { await waitForAbort(signal); return []; } : null;
  return searchFiles(item, { ...options, roots: [media], indexSearch, everythingSearch: null });
};
require("../../src/main");

async function until(check, failure) {
  for (let count = 0; count < 150; count++) {
    const value = await check();
    if (value) return value;
    await pause(25);
  }
  assert.fail(failure);
}

async function verify() {
  const win = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("library.html")),
    "Library window did not open");
  const js = (fn, ...args) => win.webContents.executeJavaScript("(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")", true);
  const click = selector => js(s => document.querySelector(s).click(), selector);
  const key = code => {
    win.focus();
    win.webContents.focus();
    for (const type of ["keyDown", "keyUp"]) win.webContents.sendInputEvent({ type, keyCode: code });
  };
  const read = () => js(itemId => window.tagger.details(itemId), Number(id));
  win.setSize(720, 480);
  win.focus();
  win.webContents.focus();
  await until(() => js(() => document.querySelector("#grid .card") !== null), "Seed video did not appear");
  await click("#grid .card");
  const relink = "#relink-open";
  await until(() => js(s => document.querySelector(s)?.textContent.includes("重新关联"), relink), "Missing video has no Relink action");

  const modal = "#relink-dialog";
  const bounds = () => js(s => {
    const { x, y, width, height } = document.querySelector(s).getBoundingClientRect();
    return { x, y, width, height };
  }, modal);
  const expectMatches = () => until(() => js(paths => {
    const rows = [...document.querySelectorAll("#relink-results [role=option]")].map(row => row.dataset.path);
    return JSON.stringify(rows) === JSON.stringify(paths);
  }, [moved, transient, renamed]), "Results did not prioritize same-sized names or include a renamed copy");
  const open = async () => {
    await click(relink);
    await until(() => js(s => document.querySelector(s)?.open, modal), "Relink did not open the search window");
    assert.equal(await js(s => document.querySelector(s).querySelector("input, label"), modal), null);
    await expectMatches();
  };

  await open();
  const fixedBounds = await bounds();
  assert.equal(fixedBounds.width, 480);
  assert.equal(chooserCalls, 0);
  assert.ok(await js(() => document.querySelector("#relink-art").hidden));
  const selectResult = file => js(location => {
    const row = Array.from(document.querySelectorAll("#relink-results [role=option]"))
      .find(option => option.dataset.path === location);
    if (!row) throw new Error("No result row for " + location);
    row.click();
    return row.getAttribute("aria-selected") === "true";
  }, file);
  await js(() => document.querySelector("#relink-results").focus());
  key("Down");
  await until(() => js(p => document.querySelector("#relink-results [aria-selected=true]")?.dataset.path === p, moved),
    "The down arrow did not select the first candidate");
  assert.equal(await js(() => getComputedStyle(document.querySelector("#relink-results [aria-selected=true]")).outlineColor),
    "rgb(3, 223, 239)");
  const searchBeforeHide = pendingSignal;
  win.hide();
  await until(() => searchBeforeHide.aborted, "Hiding the library did not cancel the search");
  await until(() => js(() => document.hidden), "Library did not go into the background");
  win.show();
  await until(() => pendingSignal !== searchBeforeHide, "The search did not resume when the library was shown");
  await expectMatches();
  key("Escape");
  await until(() => pendingSignal.aborted, "Closing the window did not cancel the active search");
  await until(() => js(s => !document.querySelector(s).open, modal), "Escape did not close Relink");
  assert.equal((await read()).path, original);
  assert.ok(await js(() => !document.getElementById("details").hidden && !!document.getElementById("relink-open")),
    "Closing Relink should keep the missing video's details open");
  assert.equal(chooserCalls, 0, "Searching and canceling should never launch the file chooser");
  holdIndex = false;
  await open();
  await click("#relink-browse");
  await until(() => chooserCalls === 1, "Manual browse did not invoke the file chooser");
  await until(() => js(() => !document.getElementById("relink-browse").disabled), "Manual cancellation did not restore the dialog");
  assert.ok(await js(s => document.querySelector(s).open, modal));
  await expectMatches();

  // An indexed result may change after it has been displayed.
  fs.appendFileSync(transient, " changed");
  assert.equal(await selectResult(transient), true);
  await click("#relink-confirm");
  await until(() => js(() => document.querySelector("#relink-error")?.textContent.includes("大小")), "Changed file was not rejected");
  assert.deepEqual(await bounds(), fixedBounds, "A validation error resized the relink dialog");
  assert.equal((await read()).path, original);
  assert.equal(await selectResult(moved), true);
  key("Enter");
  await until(() => js(s => !document.querySelector(s).open, modal), "Successful relink did not close the search");
  const item = await read();
  assert.equal(item.id, Number(id));
  assert.equal(item.path, moved);
  assert.equal(item.available, true);
  assert.equal(item.state, "done");
  assert.equal(item.duration, 1);
  assert.ok(item.cover);
  assert.deepEqual(item.analysis, analysis);
  await until(() => js(() => !document.getElementById("details").hidden &&
    document.querySelector("#detail-content .detail-actions")?.textContent.includes("定位原文件")),
  "After relinking, details did not show the available video");
  assert.equal(chooserCalls, 1);
  const response = await win.webContents.session.fetch("tagger://video/" + id);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), video);
  await js(itemId => window.tagger.openPreview(itemId), Number(id));
  const preview = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("player.html"));
  assert.ok(preview);
  await until(() => preview.webContents.executeJavaScript(
    "document.querySelector('#player').videoWidth === 64 && document.querySelector('#player').currentTime > 0"),
  "Preview did not decode and play the moved video");
  await js(() => window.tagger.closePreview());

  const relocated = path.join(media, "relocated", name);
  fs.mkdirSync(path.dirname(relocated));
  fs.renameSync(moved, relocated);
  assert.equal(await js(itemId => window.tagger.openPreview(itemId), Number(id)), false);
  await until(() => js(s => document.querySelector(s).open, modal), "Previewing a moved file did not show Relink");
  assert.deepEqual(await bounds(), fixedBounds);
  assert.equal(preview.isVisible(), false);
  await click("#relink-close");
  fs.unlinkSync(relocated);
  fs.unlinkSync(transient);
  fs.unlinkSync(renamed);
  slowQuickSearch = true;
  assert.equal(await js(itemId => window.tagger.play(itemId), Number(id)), false);
  await until(() => js(s => document.querySelector(s).open, modal), "Opening a deleted file did not show Relink");
  assert.deepEqual(await bounds(), fixedBounds);
  assert.equal(chooserCalls, 1, "Missing files should route to the shared dialog before a native file picker");
  await until(() => js(() => {
    const art = document.getElementById("relink-art");
    const svg = art.firstElementChild;
    const text = document.getElementById("relink-status").textContent;
    return art.dataset.state === "searching" && svg.clientWidth >= 240 && !svg.animationsPaused() &&
      svg.getCurrentTime() > .04 && svg.querySelector("animate").getAttribute("dur") === "1.1s" &&
      text === "正在检索…" && text === document.getElementById("missing-source-status")?.textContent;
  }), "The large search illustration did not animate while waiting");
  if (process.env.CLIPDEN_RELINK_SCREENSHOT) {
    fs.writeFileSync(process.env.CLIPDEN_RELINK_SCREENSHOT, (await win.capturePage()).toPNG());
  }
  await until(() => js(() => {
    const art = document.getElementById("relink-art");
    const text = document.getElementById("relink-status").textContent;
    return art.dataset.state === "empty" && art.firstElementChild.animationsPaused() &&
      getComputedStyle(art.querySelector(".empty-card-motion")).visibility === "hidden" &&
      !document.getElementById("relink-deepen").hidden && text === "快速检索未找到匹配的视频。" &&
      text === document.getElementById("missing-source-status")?.textContent;
  }), "The quick search did not settle into the same result in the dialog and details");
  assert.deepEqual(await bounds(), fixedBounds, "The empty result resized the relink dialog");
  await until(() => js(() => {
    const art = document.getElementById("relink-art");
    const lid = art.querySelector(".empty-lid-position");
    const { a, b, c, d, f } = new DOMMatrix(getComputedStyle(lid).transform);
    return a === 1 && b === 0 && c === 0 && d === 1 && f === 40 &&
      getComputedStyle(art.querySelector(".empty-box-opening")).visibility === "hidden" && !lid.getAnimations().length;
  }), "The lid did not settle closed while the box stayed upright");
  if (process.env.CLIPDEN_RELINK_EMPTY_SCREENSHOT) {
    fs.writeFileSync(process.env.CLIPDEN_RELINK_EMPTY_SCREENSHOT, (await win.capturePage()).toPNG());
  }
  await click("#relink-deepen");
  await until(() => js(() => {
    const text = document.getElementById("relink-status").textContent;
    return text === "未找到匹配的视频。" && text === document.getElementById("missing-source-status")?.textContent &&
      document.getElementById("relink-deepen").hidden;
  }), "A completed deep search did not show the final shared result");
  await click("#relink-close");
  assert.equal(await js(() => document.getElementById("missing-source-status")?.textContent), "未找到匹配的视频。");
}

app.whenReady().then(verify).then(() => {
  console.log("RELINK_SEARCH_PASS");
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
