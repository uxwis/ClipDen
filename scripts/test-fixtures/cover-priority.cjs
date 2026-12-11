"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const { app, BrowserWindow, nativeImage } = require("electron");
const { Covers } = require("../../src/covers");
const { Library } = require("../../src/library");

const [, , directory] = process.argv;
const profile = path.join(directory, "profile");
app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = profile;
app.disableHardwareAcceleration();

const gate = Promise.withResolvers();
const drain = Covers.prototype.drain;
Covers.prototype.drain = async function () {
  await gate.promise;
  return drain.call(this);
};
const prioritize = Covers.prototype.prioritize;
let visible = [];
Covers.prototype.prioritize = function (ids) {
  visible = ids;
  return prioritize.call(this, ids);
};
const requested = [];
const systemImage = nativeImage.createFromPath(path.resolve(__dirname, "../../ui/icon.png"));
nativeImage.createThumbnailFromPath = async file => {
  requested.push(Number(path.basename(file, ".mp4")));
  await pause(15);
  return systemImage;
};

async function until(check, message) {
  for (let attempt = 0; attempt < 210; attempt++) {
    const result = await check();
    if (result) return result;
    await pause(25);
  }
  assert.fail(message);
}

(async () => {
  fs.mkdirSync(profile);
  const library = new Library(path.join(profile, "library.sqlite"));
  library.saveSetting("shiftDrop", false);
  library.saveSetting("assetDrawerEnabled", false);
  const insert = library.db.prepare(`INSERT INTO items (path, path_key, name, size, mtime, state, queued_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'queued', 0, 0)`);
  library.db.exec("BEGIN");
  for (let id = 1; id <= 240; id++) {
    const file = path.join(directory, id + ".mp4");
    fs.writeFileSync(file, String(id));
    const canonical = fs.realpathSync(file);
    const stat = fs.statSync(canonical);
    insert.run(canonical, canonical.toLowerCase(), path.basename(file), stat.size, stat.mtimeMs);
  }
  library.db.exec("COMMIT");
  library.close();
  require("../../src/main");
  await app.whenReady();
  const win = await until(() => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("library.html")),
    "The library window did not open");
  const js = code => win.webContents.executeJavaScript(code, true);
  // Cards are inserted before the next animation frame updates the grid height.
  const laidOut = count => js(`grid.childElementCount >= ${count} && Boolean(grid.lastElementChild?.style.top)`);
  await until(() => laidOut(48), "The first video page did not render");
  for (const count of [96, 144, 192]) {
    await js("(() => { const feed = document.getElementById('video-content'); feed.scrollTop = feed.scrollHeight; })()");
    await until(() => laidOut(count), "More video pages did not render");
  }
  await until(() => visible.some(id => id < 110), "The scrolled viewport did not prioritize older videos");
  const target = visible[0];
  const selector = ".card[data-id=" + JSON.stringify(String(target)) + "]";
  await js("window.cardBeforeCover = document.querySelector(" + JSON.stringify(selector) + ")");
  gate.resolve();
  await until(() => js("window.cardBeforeCover?.querySelector('img')?.naturalWidth > 0"), "The visible card did not receive its cover");
  assert.equal(requested[0], target);
  assert.ok(await js("window.cardBeforeCover.isConnected"), "Updating a cover replaced the card");
  assert.ok(await js("window.cardBeforeCover.querySelector('.preview > svg').hasAttribute('hidden')"));

  const cardClick = (index, ctrlKey = false, shiftKey = false) => js(`document.querySelectorAll(".card")[${index}]
    .dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, ctrlKey: ${ctrlKey}, shiftKey: ${shiftKey} }))`);
  await cardClick(0);
  await cardClick(2, true);
  assert.equal(await js("document.querySelectorAll('.card.selected').length"), 2);
  await cardClick(4, false, true);
  assert.equal(await js("document.querySelectorAll('.card.selected').length"), 3);
  assert.ok(await js(`Array.from(document.querySelectorAll(".card.selected")).every(card =>
    getComputedStyle(card).borderColor === "rgb(3, 223, 239)" &&
    getComputedStyle(card).outlineColor === "rgb(3, 223, 239)" && !card.querySelector(".selection-mark"))`));
  assert.match(await js("document.getElementById('detail-content').textContent"), /已选中 3 条视频.*从库中移除/);
  await js(`(() => {
    const card = document.querySelector('.card.selected');
    card.focus();
    card.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  })()`);
  await until(() => js("!document.getElementById('removal-toast').hidden"), "Delete did not offer Undo");
  assert.match(await js("document.getElementById('removal-toast').textContent"), /已成功移除 3 条视频.*撤销/);
  assert.equal(await js("tagger.snapshot({}).then(view => view.total)"), 237);
  await js("document.querySelector('#removal-toast button').click()");
  await until(() => js("tagger.snapshot({}).then(view => view.total === 240)"), "Undo did not restore the videos");
  assert.ok(fs.existsSync(path.join(directory, "238.mp4")), "Removing a library entry deleted its media file");

  await js("document.getElementById('video-content').scrollTop = 0");
  await until(() => js("document.getElementById('video-content').scrollTop < 1"), "The queue could not be reached");
  const point = await js(`(() => {
    const list = document.getElementById("pending-list");
    const rect = list.getBoundingClientRect();
    const style = getComputedStyle(list);
    return { x: rect.left + 350, y: rect.top + 36, wide: rect.width > 124 * 6,
      noScrollbars: style.scrollbarWidth === "none" && style.overflowY === "hidden",
      noVerticalOverflow: list.scrollHeight === list.clientHeight };
  })()`);
  assert.ok(point.wide);
  assert.ok(point.noScrollbars);
  assert.ok(point.noVerticalOverflow);
  const web = win.webContents;
  web.debugger.attach("1.3");
  const mouse = (type, x, buttons) => web.debugger.sendCommand("Input.dispatchMouseEvent",
    { type, x, y: point.y, buttons, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
  await mouse("mousePressed", point.x, 1);
  await mouse("mouseMoved", point.x - 180, 1);
  await mouse("mouseReleased", point.x - 180, 0);
  await until(() => js("document.getElementById('pending-list').scrollLeft > 50"), "Dragging the pending row did not scroll it");
  await js("document.getElementById('pending-pause').click()");
  await until(() => js("document.getElementById('pending-pause').textContent === '开始打标'"), "The queue did not visually pause");
  await js("document.getElementById('pending-pause').click()");
  await until(() => js("document.getElementById('pending-pause').textContent === '暂停'"), "The queue did not resume");
  assert.ok(await js(`(() => {
    const card = document.querySelector('.pending-item');
    const background = getComputedStyle(card).backgroundColor;
    card.click();
    const selected = getComputedStyle(card);
    return card.classList.contains('selected') && selected.outlineColor === 'rgb(3, 223, 239)' &&
      selected.backgroundColor === background && !card.querySelector('.selection-mark');
  })()`), "A selected pending card should only gain a brand outline");
  console.log("COVER_SCROLL_PASS");
  app.quit();
})().catch(error => {
  gate.resolve();
  console.error(error);
  app.exit(1);
});
