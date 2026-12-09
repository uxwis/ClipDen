"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { app, BrowserWindow, screen } = require("electron");
const profile = process.argv[2];
app.setPath("appData", profile);
process.env.VIDEO_TAGGER_PROFILE = profile;

const root = process.env.CLIPDEN_TEST_APP_ROOT || path.join(__dirname, "../..");
const { dropLayout } = require(path.join(root, "src/drop-layout"));
let gesture;
require(path.join(root, "src/gesture")).watchExplorerDrag = options => {
  gesture = options;
  return () => {};
};
app.on("browser-window-created", (_event, win) => { win.show = win.focus = () => {}; });

async function until(check, label) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await delay(15);
  }
  assert.fail(label);
}

async function check() {
  await until(() => gesture, "Drop window initialization");
  const win = BrowserWindow.getAllWindows().find(win => new URL(win.webContents.getURL()).pathname.endsWith("/drop.html"));
  const web = win.webContents;
  const js = source => web.executeJavaScript(source);
  const phase = () => js("document.querySelector('#target').dataset.phase");
  const artwork = () => js(`(() => {
    const box = document.querySelector('.box');
    const { x, y } = box.getBoundingClientRect();
    return { x, y, visibility: getComputedStyle(box).visibility };
  })()`);
  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  const first = { x: x + Math.floor(width / 4), y: y + Math.floor(height / 2) };
  const next = { x: x + Math.floor(width * 3 / 4), y: first.y };
  const expected = anchor => dropLayout(anchor, display, screen.getAllDisplays()).position;
  const assertPosition = async (anchor, visibility) => {
    const { x, y } = expected(anchor);
    assert.deepEqual(await artwork(), { x, y, visibility });
  };

  // Use the real native window, but leave it click-through throughout the test.
  const setIgnoreMouseEvents = win.setIgnoreMouseEvents.bind(win);
  setIgnoreMouseEvents(true);
  win.setIgnoreMouseEvents = () => setIgnoreMouseEvents(true);
  let shows = 0;
  const showInactive = win.showInactive.bind(win);
  win.showInactive = () => { shows++; showInactive(); };

  gesture.reveal(first);
  await until(async () => win.isVisible() && await phase() === "shown", "First box appears");
  await assertPosition(first, "visible");

  const video = path.join(profile, "first-drop.mp4");
  // The import/receipt path only uses the file metadata. Decoding is separate.
  await fs.writeFile(video, "test video");
  await js(`const input = document.createElement('input');
    input.type = 'file'; input.id = 'test-file'; input.hidden = true;
    document.body.append(input);`);
  web.debugger.attach("1.3");
  const { root } = await web.debugger.sendCommand("DOM.getDocument");
  const { nodeId } = await web.debugger.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector: "#test-file" });
  await web.debugger.sendCommand("DOM.setFileInputFiles", { nodeId, files: [video] });
  await js(`(() => {
    const target = document.querySelector('#target');
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(document.querySelector('#test-file').files[0]);
    target.dispatchEvent(new DragEvent('drop', { dataTransfer, clientX: 100, clientY: 100 }));
  })()`);
  gesture.release();
  await until(async () => await phase() === "received", "First video reaches its drop receipt");
  assert.equal(await js("document.querySelector('#receipt').textContent"), "+1");
  const send = web.send.bind(web);
  let pendingReset;
  web.send = (channel, ...args) => {
    if (channel === "tagger:box-reset") pendingReset = args;
    else send(channel, ...args);
  };

  gesture.reveal(next);
  assert.equal(win.isVisible(), false, "The previous receipt window must hide immediately");
  assert.equal(shows, 1, "Native show must wait for the current renderer frame");
  await assertPosition(first, "visible"); // The renderer still has the old layout.

  // Hold the renderer's frame callbacks after the reset reaches the page.
  await js(`globalThis.frames = [];
    globalThis.realRequestFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = callback => frames.push(callback); void 0;`);
  send("tagger:box-reset", ...pendingReset);
  await until(async () => await phase() === "idle", "Renderer clears the old artwork");
  await assertPosition(next, "hidden");
  assert.equal(await js("document.querySelector('#receipt').hidden"), true);
  await js("frames.shift()(performance.now()); void 0;");
  assert.equal(shows, 1, "A frame must pass between reset and display");
  await js("frames.shift()(performance.now()); void 0;");
  await until(async () => win.isVisible() && await phase() === "shown", "Second box appears at the new position");
  await assertPosition(next, "visible");
  assert.equal(shows, 2);
  gesture.reveal(first);
  assert.equal(shows, 2, "An active drag only shows once");
  await assertPosition(next, "visible");

  gesture.cancel();
  await until(() => !win.isVisible(), "Cancelled box hides");
  gesture.reveal(first);
  send("tagger:box-reset", ...pendingReset);
  await until(async () => await phase() === "idle", "Pending box is prepared");
  gesture.release();
  await js("frames.shift()(performance.now()); frames.shift()(performance.now()); void 0;");
  await delay(50);
  assert.equal(win.isVisible(), false, "A drag which already ended must not show a late frame");
  assert.equal(shows, 2);

  await js("window.requestAnimationFrame = realRequestFrame; void 0;");
  web.send = send;
  gesture.reveal(next);
  await until(async () => win.isVisible() && await phase() === "shown", "Next drag should still show after a late reply");
  assert.equal(shows, 3);
  await assertPosition(next, "visible");
}

check().then(() => app.quit(), error => { console.error(error); app.exit(1); });
require(path.join(root, "src/main"));
