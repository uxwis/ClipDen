"use strict";

const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
app.setPath("userData", process.argv[2]);
app.disableHardwareAcceleration();

// Use the normal app's settings shape, deliberately without previewMotion.
const config = { interfaceMotion: true, modelStatus: { state: "ready" }, vision: { model: "test" }, gesture: false };
const item = { id: 1, name: "fixture.mp4", state: "done", analysis: { tags: [] }, updated_at: 0 };
let populated = false;
ipcMain.handle("tagger:settings", () => ({ ok: true, value: config }));
ipcMain.handle("tagger:folder-import-status", () => ({ ok: true, value: null }));
ipcMain.handle("tagger:snapshot", (_event, options) => ({ ok: true, value: options.tagDirectory
  ? { tags: [], counts: { total: Number(populated) }, taggedVideoCount: 0 }
  : { items: populated && !options.query ? [item] : [], total: Number(populated && !options.query),
    pages: 1, counts: { total: Number(populated) } } }));

app.whenReady().then(async () => {
  const errors = [];
  const win = new BrowserWindow({ show: false, width: 900, height: 680, webPreferences: {
    preload: path.join(root, "src/preload.js"), sandbox: true, contextIsolation: true, backgroundThrottling: false,
  } });
  win.webContents.on("console-message", event => { if (event.level === "error") errors.push(event.message); });
  const js = code => win.webContents.executeJavaScript(code);
  const settle = () => js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  const sample = id => js(`(() => {
    const svg = byId('${id}-art').firstElementChild;
    const matrix = svg.querySelector('.empty-float-motion').transform.animVal.getItem(0).matrix;
    return { paused: svg.animationsPaused(), time: svg.getCurrentTime(), y: matrix.f };
  })()`);
  const verifyMotion = async (id, scene) => {
    for (let i = 0; i < 80; i++) {
      if (await js(`!byId('${id}').hidden && byId('${id}').dataset.scene === '${scene}'`)) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    await settle();
    assert.equal(await js(`byId('${id}').hidden`), false);
    assert.equal(await js(`byId('${id}').dataset.scene`), scene);
    const first = await sample(id);
    assert.equal(first.paused, false, scene + " must play in the normal app");
    await new Promise(resolve => setTimeout(resolve, 350));
    await settle();
    const second = await sample(id);
    assert.ok(second.time > first.time + .15, scene + " must advance its SVG timeline");
    assert.notEqual(second.y, first.y, scene + " must visibly move");
  };
  try {
    await win.loadFile(path.join(root, "ui/library.html"));
    win.showInactive();
    await win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    assert.equal(await js('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);
    // Reproduce the reported workflow with real video cards, then type a search.
    populated = true;
    await js("refresh()");
    assert.equal(await js('byId("empty").hidden'), true);
    await js('search.value = "no-match"; search.dispatchEvent(new Event("input"))');
    await new Promise(resolve => setTimeout(resolve, 180));
    await verifyMotion("empty", "search");
    // Queue refreshes must neither pause nor recreate the current illustration.
    await js('window.motionBeforeRefresh = byId("empty-art").firstElementChild; refresh()');
    assert.equal(await js('window.motionBeforeRefresh === byId("empty-art").firstElementChild'), true);
    await verifyMotion("empty", "search");
    for (const [status, view, scene] of [
      ["unconfigured", "library", "setup"], ["ready", "library", "import"],
      ["ready", "tags", "tags"], ["downloading", "library", "preparing"],
      ["unavailable", "library", "reconnect"],
    ]) {
      populated = false;
      config.modelStatus = { state: status, message: "fixture" };
      await js(`(async () => { state.query = ''; directory.query = ''; selectView('${view}'); await refresh(); })()`);
      await verifyMotion(view === "tags" ? "tag-empty" : "empty", scene);
    }
    await js("(async () => { selectView('tags'); await refresh(); search.value = 'no-match'; search.dispatchEvent(new Event('input')); })()");
    await verifyMotion("tag-empty", "search");
    // An explicit app preference wins; the OS remains the fallback if unset.
    config.interfaceMotion = false;
    await js("refresh()");
    assert.equal((await sample("tag-empty")).paused, true);
    delete config.interfaceMotion;
    await js("refresh()");
    assert.equal((await sample("tag-empty")).paused, true);
    config.interfaceMotion = true;
    await js("refresh()");
    await verifyMotion("tag-empty", "search");
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [] });
    await verifyMotion("tag-empty", "search");
    assert.deepEqual(errors, []);
    console.log("EMPTY_MOTION_PASS: video search, tag search, all six empty states, refresh preservation, pause/resume and OS fallback");
    app.exit(0);
  } catch (error) { console.error(error); console.error(errors); app.exit(1); }
}).catch(error => { console.error(error); app.exit(1); });
