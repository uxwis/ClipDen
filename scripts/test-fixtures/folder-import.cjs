"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { app, BrowserWindow, dialog } = require("electron");
const { setTimeout: pause } = require("node:timers/promises");
const { Library } = require("../../src/library");
const { FolderImport } = require("../../src/folder-import");
const { mediaTools } = require("../../src/media");

const [, , directory] = process.argv;
const profile = path.join(directory, "profile");
const media = path.join(directory, "media");
fs.mkdirSync(profile);
fs.mkdirSync(path.join(media, "backup"), { recursive: true });
const movie = path.join(media, "tree.MOV");
if (process.env.CLIPDEN_MOV_SAMPLE) fs.copyFileSync(process.env.CLIPDEN_MOV_SAMPLE, movie);
else execFileSync(mediaTools(false).ffmpeg, ["-v", "error", "-f", "image2", "-pattern_type", "none",
  "-framerate", "6", "-loop", "1", "-i", path.resolve(__dirname, "../../ui/icon.png"), "-t", "2", "-c:v", "copy", movie],
  { windowsHide: true });
fs.copyFileSync(movie, path.join(media, "backup", "tree-copy.MOV"));
fs.writeFileSync(path.join(media, "pine.webm"), "two movies");

app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = profile;
app.disableHardwareAcceleration();
const library = new Library(path.join(profile, "library.sqlite"));
library.saveSetting("shiftDrop", false);
library.saveSetting("assetDrawerEnabled", false);
library.close();

const scan = FolderImport.prototype.scan;
let releaseScan;
const gate = new Promise(resolve => { releaseScan = resolve; });
FolderImport.prototype.scan = async function (job) {
  await gate;
  return scan.call(this, job);
};
let chooserCalls = 0;
dialog.showOpenDialog = async (_window, options) => {
  assert.deepEqual(options.properties, ["openDirectory"]);
  chooserCalls++;
  return { canceled: false, filePaths: [media] };
};

require("../../src/main");

async function until(check, failure) {
  for (let count = 0; count < 200; count++) {
    const value = await check();
    if (value) return value;
    await pause(25);
  }
  assert.fail(failure);
}

app.whenReady().then(async () => {
  const win = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("library.html")),
    "Library window did not open");
  const js = code => win.webContents.executeJavaScript(code, true);
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await until(() => js("!!document.getElementById('import-trigger')"), "The import menu did not render");
  assert.ok(await js("document.querySelector('#app-menu button:first-child').id === 'import-trigger'"));
  assert.equal(await js("document.querySelector('#import-menu-label').textContent"), "导入文件夹");
  await click("#app-menu-trigger");
  await click("#import-trigger");
  await until(() => chooserCalls === 1, "The menu did not open the native folder picker directly");
  await until(() => js("document.querySelector('#app-menu-trigger').dataset.importPhase === 'working'"), "Scanning was not indicated");
  await until(() => js(`(() => {
    const scene = document.querySelector('#folder-import-art svg');
    return document.querySelector('#folder-import-dialog').open && scene.dataset.emptyAnimation === 'folder-import' &&
      scene.querySelectorAll('.empty-batch-card').length === 3 && scene.getCurrentTime() > .05 && !scene.animationsPaused();
  })()`), "The shared batch-import SVG did not animate");
  const positions = await js(`(() => {
    const scene = document.querySelector('#folder-import-art svg');
    const cards = Array.from(scene.querySelectorAll('.empty-batch-card'));
    const positions = time => {
      scene.setCurrentTime(time);
      return cards.map(card => card.transform.animVal.getItem(0).matrix.f);
    };
    const before = positions(0);
    const moving = positions(.9);
    scene.setCurrentTime(0);
    return { before, moving };
  })()`);
  assert.deepEqual(positions.before.slice(0, 2), positions.moving.slice(0, 2), "The back cards should wait their turn");
  assert.notEqual(positions.before[2], positions.moving[2], "The front card should move first");
  if (process.env.CLIPDEN_IMPORT_SCREENSHOT) {
    await pause(1000);
    fs.writeFileSync(process.env.CLIPDEN_IMPORT_SCREENSHOT, (await win.capturePage()).toPNG());
  }
  await click("#background-folder-import");
  assert.ok(await js("!document.querySelector('#folder-import-dialog').open"));
  assert.match(await js("document.querySelector('#import-menu-label').textContent"), /导入中/);
  await click("#view-switch");
  assert.ok(await js("!document.querySelector('#tag-content').hidden"));
  releaseScan();
  await until(() => js("document.querySelector('#app-menu-trigger').dataset.importPhase === 'ready'"), "The review did not become available");
  if (!await js("document.querySelector('#folder-import-dialog').open")) {
    await click("#app-menu-trigger");
    await click("#import-trigger");
  }
  assert.match(await js("document.querySelector('#folder-import-counts').textContent"), /2新增视频1重复文件/);
  assert.equal(chooserCalls, 1);
  if (process.env.CLIPDEN_REVIEW_SCREENSHOT) {
    await js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))");
    fs.writeFileSync(process.env.CLIPDEN_REVIEW_SCREENSHOT, (await win.capturePage()).toPNG());
  }
  assert.equal(await js("tagger.snapshot({}).then(view => view.total)"), 0);
  await click("#confirm-folder-import");
  await until(() => js("!document.querySelector('#folder-import-dialog').open && document.querySelectorAll('.pending-item').length === 2"),
    "Imported videos did not automatically enter the tagging queue");
  assert.match(await js("document.querySelector('#toast').textContent"), /已导入 2 个视频/);
  const item = await until(() => js("tagger.snapshot({}).then(view => view.items.find(item => /\.mov$/i.test(item.name) && item.cover))"),
    "A cover was not extracted from the imported MOV");
  const card = `.card[data-id="${item.id}"]`;
  await js(`document.querySelector('${card}').dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }))`);
  await until(() => js(`(() => {
    const video = document.querySelector('${card} video');
    return video?.src.startsWith("tagger://preview/") && video.videoWidth > 0 && video.currentTime > .06;
  })()`), "The imported MOV did not play on hover");
  await js(`document.querySelector('${card}').dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }))`);
  await js(`tagger.openPreview(${item.id})`);
  const player = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("player.html")),
    "The video player did not open");
  await until(() => player.webContents.executeJavaScript(`(() => {
    const video = document.getElementById("player");
    return video.src.startsWith("tagger://compatible/") && video.videoWidth > 0 && video.currentTime > .08;
  })()`), "The imported MOV did not play in the player");
  console.log("FOLDER_IMPORT_PASS");
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
