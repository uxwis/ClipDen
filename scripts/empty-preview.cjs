"use strict";

// Render the production UI with in-memory fixtures, without starting main.js,
// opening a library, registering the Shift watcher, or accessing model services.
const { app, BrowserWindow, Menu, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { cloudProviders, localModels, localModel } = require("../src/model");
const { drawerShortcut } = require("../src/drawer-shortcut");
const { version } = require("../package.json");
const root = path.resolve(__dirname, "..");
app.setName("ClipDen Empty Preview");
// Each launch owns its Chromium cache. A preview started by Codex and another
// started by the user must never compete for the same cache or its permissions.
const previewProfile = fs.mkdtempSync(path.join(app.getPath("temp"), "clipden-empty-preview-"));
app.setPath("userData", previewProfile);
// The artwork only needs SVG/CSS; software rendering also supports machines
// whose GPU cache or driver cannot initialize in a separate preview process.
app.disableHardwareAcceleration();
if (process.platform === "win32") app.setAppUserModelId("com.clipden.empty-preview");

const scenes = [
  { id: "setup", label: "未配置模型", state: "unconfigured", message: "尚未设置视觉模型。" },
  { id: "import", label: "空视频库", state: "ready", message: "" },
  { id: "tags", label: "空标签页", state: "ready", message: "" },
  { id: "search", label: "搜索无结果", state: "ready", message: "" },
  { id: "preparing", label: "模型准备中", state: "downloading", message: "本地视觉模型正在准备或下载，完成并启用后会自动开始打标。" },
  { id: "reconnect", label: "模型暂不可用", state: "unavailable", message: "暂时无法连接视觉模型。视频已保留，模型就绪后会自动继续打标。" },
];
let scene = scenes[0];
let motion = true;
let gesture = true;
let drawerEnabled = true;
let window;

const previewOnly = () => { throw new Error("这里是空状态预览。请在 ClipDen 主窗口导入视频、下载或保存模型。"); };
const drawerPreferences = () => ({ drawerEnabled, drawerShortcut, drawerShortcutAvailable: false });
const methods = {
  settings: () => ({
    appVersion: version, ...drawerPreferences(),
    vision: scene.state === "ready" ? { model: localModel } : null,
    modelStatus: { state: scene.state, message: scene.message },
    modelSource: "local", cloudProfiles: {}, cloudProviders, localModels, localModel,
    gesture, gestureError: "", interfaceMotion: motion, previewMotion: motion,
  }),
  snapshot: options => options?.tagDirectory
    ? { tags: [], counts: { total: 0 }, taggedVideoCount: 0 }
    : { items: [], total: 0, pages: 1, counts: { total: 0 } },
  details: () => null,
  "local-model-inventory": () => ({ installed: [] }),
  gesture: enabled => { gesture = !!enabled; },
  "set-drawer-enabled": enabled => { drawerEnabled = enabled; return drawerPreferences(); },
  choose: previewOnly, drop: previewOnly, "choose-import-folder": previewOnly,
  "folder-import-status": () => null, "save-model": previewOnly,
  "download-local-model": previewOnly, "test-model": previewOnly,
  "open-local-logs": previewOnly, "open-provider-key": previewOnly, "open-feedback": previewOnly,
};
for (const [name, handler] of Object.entries(methods)) {
  ipcMain.handle("tagger:" + name, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) return { ok: false, error: "无效的预览请求。" };
    try { return { ok: true, value: await handler(...args) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
}

function updateMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "切换空状态", submenu: scenes.map((entry, index) => ({
      label: entry.label, type: "radio", checked: scene.id === entry.id,
      accelerator: "CmdOrCtrl+" + (index + 1), click: () => runScene(entry),
    })) },
    { label: "预览选项", submenu: [
      { label: "播放动画", type: "checkbox", checked: motion, click: item => { motion = item.checked; window.webContents.send("tagger:changed"); } },
      { label: "重新播放当前场景", accelerator: "CmdOrCtrl+R", click: () => runScene(scene) },
      { type: "separator" },
      { label: "关闭预览", role: "close" },
    ] },
  ]));
}

async function applyScene() {
  // Scene values are developer-owned constants, never page or user input.
  await window.webContents.executeJavaScript(`(async () => {
    if (dialog.open) dialog.close();
    state.query = ${JSON.stringify(scene.id === "search" ? "不存在的灵感" : "")};
    directory.query = "";
    selectView(${JSON.stringify(scene.id === "tags" ? "tags" : "library")});
    showView();
    delete byId("empty").dataset.content;
    delete byId("tag-empty").dataset.content;
    await refresh();
  })()`);
  window.setTitle("ClipDen · 空状态预览 · " + scene.label + "（Ctrl+1–6 切换）");
}

async function runScene(entry) {
  scene = entry;
  updateMenu();
  try { await applyScene(); }
  catch (error) { console.error("空状态预览失败：", error.message); }
}

app.whenReady().then(async () => {
  window = new BrowserWindow({
    width: 1140, height: 800, minWidth: 720, minHeight: 480,
    show: false, backgroundColor: "#1f1f1f", icon: path.join(root, "ui/icon.ico"),
    webPreferences: { preload: path.join(root, "src/preload.js"), sandbox: true, contextIsolation: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  updateMenu();
  await window.loadFile(path.join(root, "ui/library.html"));
  await applyScene();
  window.show();
  window.focus();
  console.info("空状态预览已打开。使用顶部「切换空状态」菜单或 Ctrl+1–6 切换；现有素材库不受影响。");
}).catch(error => { console.error(error); app.exit(1); });
app.on("window-all-closed", () => app.quit());
