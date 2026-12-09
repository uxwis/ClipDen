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

function createCandidate(folder, content) {
  const parent = path.join(media, folder);
  fs.mkdirSync(parent, { recursive: true });
  const file = path.join(parent, name);
  fs.writeFileSync(file, content);
  return fs.realpathSync.native(file);
}

const sample = path.join(directory, "sample.webm");
execFileSync(mediaTools(false).ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=64x48:rate=4",
  "-t", "1", "-c:v", "libvpx", sample], { windowsHide: true });
const video = fs.readFileSync(sample);
const moved = createCandidate("moved", video);
const transient = createCandidate("transient", Buffer.alloc(video.length));
const other = createCandidate("other", "different size");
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
const pendingQuery = "晨雾";
let firstSignal, pendingSignal;
function waitForAbort(signal) {
  return signal.aborted ? Promise.resolve() : new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
}
const searchFiles = search.searchRelinkCandidates;
search.searchRelinkCandidates = async (item, query, options) => {
  if (query === pendingQuery) pendingSignal = options.signal;
  // Leave the first index request pending: the UI has to render matches from the directory walk before it completes.
  let indexSearch = null;
  if (!firstSignal || query === pendingQuery) {
    firstSignal ??= options.signal;
    indexSearch = async () => { await waitForAbort(options.signal); return []; };
  }
  return searchFiles(item, query, { ...options, roots: [media], indexSearch, everythingSearch: null });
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
  const queryBox = "#relink-query";
  const expectMatches = () => until(() => js((s, paths) => paths.every(p => document.querySelector(s).textContent.includes(p)),
    modal, [moved, transient, other]), "Results did not display different locations of identically named videos");
  const open = async () => {
    await click(relink);
    await until(() => js(s => document.querySelector(s)?.open, modal), "Relink did not open the search window");
    assert.equal(await js(s => document.querySelector(s).value, queryBox), path.parse(name).name);
    await expectMatches();
  };

  await open();
  assert.equal(chooserCalls, 0);
  const selectResult = file => js(location => {
    const row = Array.from(document.querySelectorAll("#relink-results [role=option]"))
      .find(option => option.dataset.path === location);
    if (!row) throw new Error("No result row for " + location);
    row.click();
    return row.getAttribute("aria-disabled") === "true";
  }, file);
  assert.equal(await selectResult(other), true, "An incompatible match should be disabled");
  await js(s => document.querySelector(s).focus(), queryBox);
  key("Down");
  await until(() => js(() => !!document.querySelector("#relink-results [aria-selected=true]:not([aria-disabled=true])")),
    "The down arrow did not select an eligible video");
  await js((s, text) => {
    const input = document.querySelector(s);
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, queryBox, pendingQuery);
  await until(() => pendingSignal, "Editing the query did not launch another search");
  assert.ok(firstSignal.aborted, "Editing the query did not cancel the previous search");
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
  await open();
  await click("#relink-browse");
  await until(() => chooserCalls === 1, "Manual browse did not invoke the file chooser");
  await until(() => js(() => !document.getElementById("relink-browse").disabled), "Manual cancellation did not restore the dialog");
  assert.ok(await js(s => document.querySelector(s).open, modal));
  await expectMatches();

  // An indexed result may change after it has been displayed.
  fs.appendFileSync(transient, " changed");
  assert.equal(await selectResult(transient), false);
  await click("#relink-confirm");
  await until(() => js(() => document.querySelector("#relink-error")?.textContent.includes("大小")), "Changed file was not rejected");
  assert.equal((await read()).path, original);
  assert.equal(await selectResult(moved), false);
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
}

app.whenReady().then(verify).then(() => {
  console.log("RELINK_SEARCH_PASS");
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
