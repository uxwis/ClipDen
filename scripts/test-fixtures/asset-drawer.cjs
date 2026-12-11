"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { setTimeout: pause } = require("node:timers/promises");
const { app, BrowserWindow, globalShortcut, screen, Tray } = require("electron");
const { Library } = require("../../src/library");
const { mediaTools } = require("../../src/media");

const [directory, shortcutState] = process.argv.slice(2);
const profile = path.join(directory, "profile");
const database = path.join(profile, "library.sqlite");
const original = path.join(directory, "原始素材.webm");
const missing = path.join(directory, "移走的素材.mov");
app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = profile;
app.disableHardwareAcceleration();
fs.mkdirSync(profile);
execFileSync(mediaTools(false).ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=96x64:rate=12",
  "-t", "2", "-c:v", "libvpx", original], { windowsHide: true });
const originalBytes = fs.readFileSync(original);

const library = new Library(database);
const occupied = shortcutState === "occupied";
if (occupied) library.saveSetting("shiftDrop", false);
library.saveSetting("visionSource", "cloud");
const insert = library.db.prepare(`INSERT INTO items
  (path, path_key, name, size, mtime, state, cover_failed, analysis, queued_at, updated_at)
  VALUES (?, ?, ?, ?, 0, ?, 1, ?, 0, 0)`);
insert.run(missing, missing.toLowerCase(), path.basename(missing), originalBytes.length, "done", null);
insert.run(original, original.toLowerCase(), path.basename(original), originalBytes.length, "queued", JSON.stringify({ tags: ["晨雾"] }));
library.close();

// Other UI tests run in parallel. Exercise the registered callback without claiming their system shortcut.
const expectedShortcut = "Ctrl+Shift+F8";
const attempts = [];
const unregistered = [];
let openWithShortcut;
let drawerMenu;
const setContextMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (menu) {
  drawerMenu = menu.items.find(item => item.label.startsWith("素材抽屉"));
  return setContextMenu.call(this, menu);
};
globalShortcut.register = (accelerator, callback) => {
  attempts.push(accelerator);
  if (occupied) return false;
  openWithShortcut = callback;
  return true;
};
globalShortcut.unregister = accelerator => { unregistered.push(accelerator); };
require("../../src/main");

async function until(check, description) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const result = await check();
    if (result) return result;
    await pause(25);
  }
  assert.fail(description);
}

const windowFor = page => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes(`/${page}.html`));
const js = (window, fn, ...args) => window.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);

async function verify() {
  await until(() => drawerMenu, "The drawer was not added to the tray menu");
  assert.deepEqual(attempts, [expectedShortcut]);
  assert.equal(drawerMenu.label.includes(expectedShortcut), !occupied);
  assert.equal(typeof openWithShortcut === "function", !occupied);
  const main = windowFor("library");
  main.hide();
  const open = openWithShortcut || (() => drawerMenu.click());
  open();
  const drawer = await until(() => windowFor("asset-drawer")?.isVisible() && windowFor("asset-drawer"), "The shortcut did not open the drawer");
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = drawer.getBounds();
  assert.ok(x >= workArea.x && y >= workArea.y && x + width <= workArea.x + workArea.width && y + height <= workArea.y + workArea.height);
  assert.equal(main.isVisible(), false);
  const drawerJs = (fn, ...args) => js(drawer, fn, ...args);
  const names = () => drawerJs(() => Array.from(document.querySelectorAll(".asset"), element => element.title));
  await until(async () => (await names()).length === 2, "Recent assets did not load");
  assert.deepEqual(await names(), [path.basename(original), path.basename(missing)]);
  assert.equal(await drawerJs(() => document.activeElement.id), "search");
  assert.equal(await drawerJs(() => document.querySelector("footer").hidden), true);
  open();
  drawer.emit("blur");
  assert.equal(drawer.isVisible(), true, "Repeated activation and focus loss must leave the drawer open");

  const search = value => drawerJs(value => {
    const input = document.getElementById("search");
    input.value = value;
    input.dispatchEvent(new Event("input"));
  }, value);
  await search("晨雾");
  await until(async () => (await names()).length === 1, "The asset drawer did not search tags");
  assert.deepEqual(await names(), [path.basename(original)]);
  const point = (selector, inset = 12) => drawerJs((selector, inset) => {
    const { left, top } = document.querySelector(selector).getBoundingClientRect();
    return { x: left + inset, y: top + 12 };
  }, selector, inset);
  const thumbnail = await point(".asset .thumbnail");
  const { x: mouseX, y: mouseY } = thumbnail;
  const filename = await point(".asset .asset-copy");
  const cardPadding = await point(".asset", 3);
  const searchField = await point("#search");
  const web = drawer.webContents;
  const drag = async () => {
    await web.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mousePressed", x: mouseX, y: mouseY, button: "left", buttons: 1, clickCount: 1 });
    await web.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x: mouseX + 24, y: mouseY + 12, button: "left", buttons: 1 });
    await web.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseReleased", x: mouseX + 24, y: mouseY + 12, button: "left", clickCount: 1 });
  };
  web.debugger.attach("1.3");
  const move = point => web.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  const previewStopped = () => drawerJs(() => !document.querySelector(".thumbnail video"));
  const hoverCard = async point => {
    await move(point);
    await until(() => drawerJs(() => {
      const video = document.querySelector(".thumbnail .hover-video.playing");
      return video?.muted && !video.paused && video.currentTime > 0.08;
    }), "The card did not play its video on hover");
  };
  await hoverCard(filename);
  await drawerJs(() => { window.previewUnderTest = document.querySelector(".thumbnail video"); });
  await move(thumbnail);
  assert.equal(await drawerJs(() => document.querySelector(".thumbnail video") === window.previewUnderTest), true,
    "Moving from the filename to the thumbnail should keep the same preview playing");
  await move(searchField);
  await until(previewStopped, "Leaving the card did not stop playback");
  await hoverCard(cardPadding);
  let sentFile;
  web.startDrag = ({ file, icon }) => {
    assert.ok(drawer.isVisible());
    assert.equal(icon.isEmpty(), false);
    sentFile = file;
  };
  await drag();
  await until(() => !drawer.isVisible() && sentFile, "Dragging the asset did not start a native file drag and hide the drawer");
  assert.equal(sentFile, original);
  assert.deepEqual(fs.readFileSync(original), originalBytes);
  assert.equal(await previewStopped(), true, "Dragging after preview should release the video player");

  open();
  await until(() => drawer.isVisible(), "The drawer did not reopen");
  assert.equal(await drawerJs(() => document.getElementById("search").value), "晨雾");
  web.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
  web.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
  await until(() => !drawer.isVisible(), "Escape did not hide the drawer");

  main.show();
  assert.deepEqual(await js(main, () => Array.from(document.querySelectorAll("#app-menu button"), button => button.textContent.trim())), ["导入文件夹", "设置"]);
  const openSettings = () => js(main, () => { document.getElementById("app-menu").showPopover(); document.getElementById("settings-trigger").click(); });
  const settingsOpen = () => js(main, () => document.getElementById("settings-dialog").open);
  await openSettings();
  await until(settingsOpen, "Settings did not open");
  assert.deepEqual(await js(main, () => {
    const actions = document.querySelector("#settings-dialog section.asset-actions");
    return [
      actions.contains(document.getElementById("drawer-toggle")),
      actions.contains(document.getElementById("gesture-toggle")),
      document.getElementById("drawer-toggle").checked,
      document.getElementById("gesture-toggle").checked,
      document.getElementById("drawer-shortcut").textContent,
      document.getElementById("drawer-shortcut-unavailable").hidden,
    ];
  }), [true, true, true, !occupied, expectedShortcut, !occupied]);
  const flipSwitch = (id, enabled) => {
    return js(main, id => document.getElementById(id).click(), id).then(() => until(() => js(main, (id, enabled) => {
      const toggle = document.getElementById(id);
      return !toggle.disabled && toggle.checked === enabled;
    }, id, enabled), `${id} did not save its new state`));
  };
  if (occupied) await flipSwitch("gesture-toggle", true);

  await open();
  await until(() => drawer.isVisible(), "The drawer did not open before disabling it");
  const previousTrayItem = drawerMenu;
  await flipSwitch("drawer-toggle", false);
  assert.equal(drawer.isVisible(), false);
  assert.equal(drawerMenu, undefined, "The disabled drawer should be removed from the tray");
  assert.deepEqual(unregistered, occupied ? [] : [expectedShortcut]);
  await previousTrayItem.click();
  assert.equal(drawer.isVisible(), false, "An earlier tray action must respect the disabled drawer");
  const saved = new Library(database);
  try { assert.equal(saved.setting("assetDrawerEnabled", true), false); }
  finally { saved.close(); }

  await js(main, () => document.getElementById("close-settings").click());
  assert.equal(await settingsOpen(), false);
  await openSettings();
  await until(settingsOpen, "Settings did not reopen");
  assert.equal(await js(main, () => document.getElementById("drawer-toggle").checked), false);
  assert.equal(await js(main, () => document.getElementById("gesture-toggle").checked), true);
  await flipSwitch("drawer-toggle", true);
  assert.deepEqual(attempts, [expectedShortcut, expectedShortcut]);
  assert.ok(drawerMenu, "Re-enabling the drawer should restore its tray entry");
  await open();
  await until(() => drawer.isVisible(), "The re-enabled drawer did not open");
  await search("移走");
  await until(async () => (await names())[0] === path.basename(missing), "The asset drawer did not search filenames");
  sentFile = null;
  await drag();
  await until(() => drawerJs(() => !document.getElementById("relink").hidden), "The missing file did not offer relinking");
  assert.equal(sentFile, null);
  await drawerJs(() => document.getElementById("relink").click());
  await until(() => js(main, () => document.getElementById("relink-dialog").open), "The existing relink dialog did not open");
  assert.equal(drawer.isVisible(), false);
  assert.match(await js(main, () => document.getElementById("relink-original").textContent), /移走的素材\.mov/);
  web.debugger.detach();
}

app.whenReady().then(verify).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
app.on("will-quit", () => {
  assert.deepEqual(unregistered, occupied ? [] : [expectedShortcut, expectedShortcut]);
  console.log("ASSET_DRAWER_PASS");
});
