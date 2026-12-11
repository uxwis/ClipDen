"use strict";

const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const {
  app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, net, protocol,
  safeStorage, screen, session, shell,
} = require("electron");
const { Library, ACTIVE, fileAvailable } = require("./library");
const { searchRelinkCandidates } = require("./relink-search");
const { mediaTools, VIDEO_EXTENSIONS } = require("./media");
const { createModelSettings, downloadLocalModel, listLocalModels, localModels, cloudProviders } = require("./model");
const { throwIfAborted } = require("./analysis");
const { createOllamaRuntime, runtimeVersion } = require("./ollama-windows");
const { hasModelFakeIp, probeModelNetwork } = require("./ollama-network");
const { Queue } = require("./queue");
const { visionStatus } = require("./vision-status");
const { Covers } = require("./covers");
const { FolderImport } = require("./folder-import");
const { createPlayback } = require("./playback");
const { createPreview } = require("./preview");
const { watchExplorerDrag } = require("./gesture");
const { drawerShortcut, watchDrawerShortcut } = require("./drawer-shortcut");
const { dropLayout } = require("./drop-layout");
const { t, format, emitStatus, setLanguage } = require("../ui/i18n");
const tagging = require("../ui/tagging-preferences");

const ui = path.join(__dirname, "../ui");
const icon = path.join(ui, "icon.png");
const appIcon = path.join(ui, "icon.ico");
const filters = () => [{ name: t("videoFileFilter"), extensions: VIDEO_EXTENSIONS }];
const bounds = { width: 320, height: 220 };
const drawerEnabledSetting = "assetDrawerEnabled";

const oldProfile = path.join(app.getPath("appData"), "AI Video Tagger Desktop");
// A renamed Electron runtime can report isPackaged while loading source through its default app.
const packaged = app.isPackaged && !process.defaultApp;
const profile = !packaged && process.env.VIDEO_TAGGER_PROFILE
  ? path.resolve(process.env.VIDEO_TAGGER_PROFILE) : oldProfile;
app.setName("ClipDen");
if (process.platform === "win32") app.setAppUserModelId("com.aivideotagger.desktop");
fs.mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
protocol.registerSchemesAsPrivileged([{ scheme: "tagger", privileges: { standard: true, secure: true, stream: true } }]);

let mainWindow, box, tray, library, queue, model, covers, playback, ollama;
let videoPreview;
let assetDrawer;
let drawerEnabled;
let drawerOpening = false;
let drawerDragging = false;
let drawerShortcutRegistered = false;
let stopDrawerShortcutWatch;
let stopWatching, gestureFailed = false;
let boxMode = "hidden";
let boxSession = 0;
let boxHovered = false;
let hideTimer;
let quitting = false;
let shutdownReady = false;
let shutdownTask;
let updates;
let startUpdateTimer, updateTimer, updateNotification;
let installUpdateOnQuit = false;
let localDownload;
let relinkSearch;
let undoRemoval;
let undoTimer;
let folderImport;
let pickingFolder = false;

const windows = [() => mainWindow, () => box];
function send(window, channel, payload) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
    window.webContents.send(channel, payload);
  }
}
function changed() {
  send(mainWindow, "tagger:changed");
  if (assetDrawer?.isVisible()) send(assetDrawer, "tagger:changed");
}

function coverChanged(item) {
  send(mainWindow, "tagger:cover-changed", item);
  if (assetDrawer?.isVisible()) send(assetDrawer, "tagger:cover-changed", item);
}
const gestureError = () => gestureFailed ? t("gestureFailed") : "";
const modelStatus = () => visionStatus({
  configured: !!model.publicSettings(), ready: queue.modelReady,
  error: queue.configError, downloading: !!localDownload, paused: queue.paused,
});

function newWindow(options) {
  const window = new BrowserWindow({
    show: false, icon: appIcon,
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true },
    ...options,
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  return window;
}

function showMain() {
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
}

function startUpdates() {
  if (!packaged || process.platform !== "win32" || process.arch !== "x64" ||
      !fs.existsSync(path.join(process.resourcesPath, "clipden-nsis"))) return;
  try {
    const { createWindowsUpdate } = require("./windows-update");
    updates = createWindowsUpdate({
      request: (url, options) => net.fetch(url, options),
      onStatus: status => {
        send(mainWindow, "tagger:update-status", status);
        if (status.phase !== "ready" || mainWindow.isFocused() || !Notification.isSupported()) return;
        try {
          updateNotification = new Notification({ title: "ClipDen", body: t("updateReady", status), icon });
          updateNotification.on("click", showMain);
          updateNotification.show();
        } catch (error) {
          console.warn("ClipDen update notification:", error.message);
        }
      },
    });
    startUpdateTimer = setTimeout(() => updates.check(), 15000);
    updateTimer = setInterval(() => updates.check(), 4 * 60 * 60 * 1000);
  } catch (error) {
    console.warn("ClipDen update initialization:", error.message);
  }
}

async function showAssetDrawer() {
  if (!drawerEnabled || quitting || drawerOpening || drawerDragging || (assetDrawer?.isVisible() && assetDrawer.isFocused())) return;
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const margin = 12;
  const width = Math.min(352, workArea.width - margin * 2);
  const height = Math.min(544, Math.floor(workArea.height * 0.72));
  const position = { x: workArea.x + workArea.width - width - margin, y: workArea.y + margin, width, height };
  drawerOpening = true;
  try {
    if (!assetDrawer) {
      const { language } = library.taggingPreferences();
      const window = newWindow({
        ...position, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false,
        fullscreenable: false, backgroundColor: "#131d25", title: t("assetDrawer"),
        webPreferences: { preload: path.join(__dirname, "drawer-preload.js"), sandbox: true, contextIsolation: true },
      });
      assetDrawer = window;
      window.on("close", event => {
        if (!quitting) { event.preventDefault(); if (!drawerDragging) window.hide(); }
      });
      window.on("closed", () => { assetDrawer = undefined; });
      try { await window.loadFile(path.join(ui, "asset-drawer.html"), { query: { lang: language } }); }
      catch (error) { if (!window.isDestroyed()) window.destroy(); throw error; }
    }
    if (quitting || !drawerEnabled) return;
    assetDrawer.setBounds(position);
    if (!assetDrawer.isVisible()) assetDrawer.showInactive();
    assetDrawer.focus();
    send(assetDrawer, "tagger:drawer-shown");
  } finally {
    drawerOpening = false;
  }
}

const openDrawer = () => showAssetDrawer().catch(error => console.error("Could not open the asset drawer", error));

function startDrawerShortcut() {
  if (drawerShortcutRegistered) return;
  try {
    drawerShortcutRegistered = globalShortcut.register(drawerShortcut, openDrawer);
    if (!drawerShortcutRegistered) console.warn(`Could not register ${drawerShortcut} for the ClipDen asset drawer.`);
    else if (process.platform === "win32") stopDrawerShortcutWatch = watchDrawerShortcut(openDrawer);
  } catch (error) {
    console.warn("Could not start the asset drawer shortcut", error.message);
  }
}

function stopDrawerShortcut() {
  stopDrawerShortcutWatch?.();
  stopDrawerShortcutWatch = undefined;
  if (drawerShortcutRegistered) {
    globalShortcut.unregister(drawerShortcut);
    drawerShortcutRegistered = false;
  }
}

function drawerPreferences() {
  return { drawerEnabled, drawerShortcut, drawerShortcutAvailable: drawerShortcutRegistered };
}

function updateTrayMenu() {
  const items = [{ label: t("openClipDen"), click: showMain }];
  if (drawerEnabled) {
    const label = drawerShortcutRegistered ? `${t("assetDrawer")} (${drawerShortcut})` : t("assetDrawer");
    items.push({ label, click: openDrawer });
  }
  items.push({ type: "separator" }, { label: t("quit"), click: () => app.quit() });
  tray?.setContextMenu(Menu.buildFromTemplate(items));
}

function updateLanguage(language) {
  setLanguage(language);
  updateTrayMenu();
  box?.setTitle(t("dropBoxTitle"));
  send(box, "tagger:language", language);
  assetDrawer?.setTitle(t("assetDrawer"));
  send(assetDrawer, "tagger:language", language);
  videoPreview?.setLanguage(language);
}

function hideBox() {
  clearTimeout(hideTimer);
  hideTimer = null;
  boxMode = "hidden";
  boxHovered = false;
  box?.setIgnoreMouseEvents(true);
  box?.hide();
}

function closeBox() {
  if (boxMode === "preparing") {
    hideBox();
    return;
  }
  if (boxMode !== "gesture") return;
  clearTimeout(hideTimer);
  boxMode = "closing";
  box.setIgnoreMouseEvents(true);
  send(box, "tagger:box-dismiss", boxSession);
  hideTimer = setTimeout(hideBox, 360);
}

function showBox(anchor) {
  if (!box || quitting || boxMode === "preparing" || (boxMode === "gesture" && !hideTimer)) return;
  // The previous receipt can still be on screen when the next drag starts.
  hideBox();
  boxMode = "preparing";
  const display = screen.getDisplayNearestPoint(anchor);
  const layout = dropLayout(anchor, display, screen.getAllDisplays());
  box.setBounds(layout.bounds);
  send(box, "tagger:box-reset", { ...layout.position, session: ++boxSession, motion: true });
}

function startGesture() {
  stopWatching?.();
  stopWatching = null;
  gestureFailed = false;
  if (!library.setting("shiftDrop", true)) {
    if (boxMode === "preparing" || boxMode === "gesture") hideBox();
    return;
  }
  try {
    stopWatching = watchExplorerDrag({
      cursor: () => screen.getCursorScreenPoint(),
      reveal: showBox,
      release: () => {
        if (boxMode === "preparing") hideBox();
        // Let the native drop reach the renderer before dismissing an unused box.
        if (boxMode === "gesture") hideTimer = setTimeout(closeBox, 240);
      },
      cancel: closeBox,
      dropWindow: () => boxMode === "gesture" ? { handle: box.getNativeWindowHandle(), hovered: boxHovered } : null,
    });
  } catch (error) {
    console.error("Could not start Explorer gesture", error.message);
    gestureFailed = true;
  }
}

async function enqueue(inputs, session = null) {
  if (!Array.isArray(inputs) || !inputs.every(item => typeof item === "string")) {
    throw new Error(t("pathsMissing"));
  }
  if (session !== null) {
    if (boxMode !== "gesture" || session !== boxSession) throw new Error(t("dropEnded"));
    clearTimeout(hideTimer);
    hideTimer = null;
    boxMode = "receipt";
    boxHovered = false;
    // The desktop-wide drop surface must stop intercepting input after the drop.
    box.setIgnoreMouseEvents(true);
  }
  try {
    const stats = await library.enqueue(inputs);
    if (stats.added) {
      changed();
      covers.kick();
      queue.kick();
    }
    const status = modelStatus();
    const waitingForModel = !["ready", "paused"].includes(status.state);
    if (session !== null && waitingForModel && (stats.added || stats.duplicate || stats.busy)) {
      showMain();
      send(mainWindow, "tagger:model-setup-needed");
    }
    return { ...stats, waitingForModel, modelStatus: status };
  } finally {
    if (session !== null && session === boxSession && boxMode === "receipt") {
      hideTimer = setTimeout(hideBox, 1480);
    }
  }
}

function handle(channel, action, allowed = windows.slice(0, 1)) {
  ipcMain.handle("tagger:" + channel, async (event, ...args) => {
    if (quitting || !allowed.some(get => get()?.webContents === event.sender) ||
        event.senderFrame !== event.sender.mainFrame) {
      return { ok: false, error: t("actionUnavailable") };
    }
    try {
      return { ok: true, value: await action(...args, event.sender) };
    } catch (error) {
      return { ok: false, error: format(error.localized || error.message) || t("actionFailed") };
    }
  });
}

function stopRelinkSearch() {
  relinkSearch?.controller.abort();
  relinkSearch = undefined;
}

function showRelink(item) {
  if (ACTIVE.includes(item.state)) throw new Error(t("drawerRelinkBusy"));
  if (videoPreview?.window()?.isVisible()) videoPreview.close();
  assetDrawer?.hide();
  showMain();
  send(mainWindow, "tagger:show-relink", item.id);
  return false;
}

async function searchRelink(id, requestId, fullSearch) {
  if (!Number.isSafeInteger(requestId) || requestId < 1) {
    throw new Error(t("actionUnavailable"));
  }
  stopRelinkSearch();
  const empty = { candidates: [], limited: false };
  const item = library.get(id);
  if (!item || ACTIVE.includes(item.state)) throw new Error(t("actionUnavailable"));
  const controller = new AbortController();
  relinkSearch = { id, requestId, controller };
  try {
    // A missing file may live on a disconnected share. Searching local drives
    // can start immediately. Library.relink checks the old path before writing.
    const result = await searchRelinkCandidates(item, {
      signal: controller.signal,
      timeLimitMs: fullSearch === true ? 0 : 3000,
      priorityDirectories: library.recentDirectories(),
      onUpdate: result => {
        if (!controller.signal.aborted) {
          send(mainWindow, "tagger:relink-results", { id, requestId, ...result });
        }
      },
    });
    return controller.signal.aborted ? empty : result;
  } catch (error) {
    if (controller.signal.aborted) return empty;
    throw error;
  } finally {
    if (relinkSearch?.controller === controller) relinkSearch = undefined;
  }
}

function registerActions() {
  const pendingWindow = input => {
    const offset = Number.isSafeInteger(input?.offset) ? Math.max(0, input.offset) : 0;
    const limit = Number.isSafeInteger(input?.limit) ? Math.min(256, Math.max(1, input.limit)) : 24;
    return library.pendingRange(offset, limit);
  };
  handle("pending-window", pendingWindow);
  handle("visible-covers", ids => {
    if (!Array.isArray(ids)) return;
    covers.prioritize([...new Set(ids.slice(0, 256).filter(id => Number.isSafeInteger(id) && id > 0))]);
  });
  const importOptions = input => ({ includeSubfolders: input?.includeSubfolders !== false,
    excluded: Array.isArray(input?.excluded) ? input.excluded.filter(name => typeof name === "string") : [] });
  handle("snapshot", options => {
    if (options?.tagDirectory === true) return library.tagDirectory();
    const view = library.list({
      query: String(options?.query || "").trim().slice(0, 200),
      tag: String(options?.tag || "").slice(0, tagging.maxTagLength),
      page: Math.max(0, Math.trunc(Number(options?.page) || 0)),
      batches: Number.isSafeInteger(options?.batches) && options.batches > 0 ? options.batches : 1,
      queue: options?.queue === true,
    });
    if (options?.pending) view.pending = pendingWindow(options.pending);
    return view;
  });
  handle("details", async id => {
    const item = library.get(id);
    if (!item) return item;
    const locations = await library.locations(item);
    return { ...item, available: locations.some(source => source.available), locations };
  });
  const drawerOnly = [() => assetDrawer];
  const dragIcon = nativeImage.createFromPath(icon).resize({ width: 32 });
  const drawerItem = id => Number.isSafeInteger(id) && id > 0 ? library.get(id) : null;
  handle("drawer-list", (query, batches) => {
    if (typeof query !== "string" || !Number.isSafeInteger(batches) || batches < 1) {
      throw new Error(t("actionUnavailable"));
    }
    const result = library.list({ query: query.trim().slice(0, 200), batches });
    return {
      pages: result.pages,
      items: result.items.map(({ id, name, mtime, cover, updated_at, analysis }) => ({
        id, name, mtime, cover, updated_at, tags: Array.isArray(analysis?.tags) ? analysis.tags.slice(0, 2) : [],
      })),
    };
  }, drawerOnly);
  handle("drawer-drag", async (id, sender) => {
    if (!drawerEnabled || drawerDragging || !assetDrawer.isVisible()) throw new Error(t("actionUnavailable"));
    const original = drawerItem(id);
    if (!original) throw new Error(t("videoMissing"));
    drawerDragging = true;
    try {
      const item = await library.resolveSource(original);
      if (!item || !await fileAvailable(item.path)) return false;
      if (quitting || !drawerEnabled || !assetDrawer.isVisible() || !path.isAbsolute(item.path) || library.get(id)?.path !== original.path) {
        throw new Error(t("actionUnavailable"));
      }
      // On Windows this runs the native drag loop until the mouse is released or the drag is canceled.
      sender.startDrag({ file: item.path, icon: dragIcon });
      if (!quitting) assetDrawer.hide();
      return true;
    } finally {
      drawerDragging = false;
      if (!quitting && !drawerEnabled) assetDrawer.hide();
    }
  }, drawerOnly);
  handle("drawer-hide", () => { if (!drawerDragging) assetDrawer.hide(); }, drawerOnly);
  handle("drawer-relink", id => {
    const item = drawerItem(id);
    if (!item) throw new Error(t("videoMissing"));
    return showRelink(item);
  }, drawerOnly);
  ipcMain.on("tagger:box-ready", (event, session) => {
    if (quitting || boxMode !== "preparing" || session !== boxSession ||
        event.sender !== box.webContents || event.senderFrame !== event.sender.mainFrame) return;
    boxMode = "gesture";
    send(box, "tagger:box-show", session);
    box.showInactive();
    box.setIgnoreMouseEvents(false);
  });
  ipcMain.on("tagger:box-hover", (event, session, hovering) => {
    if (event.sender === box.webContents && event.senderFrame === event.sender.mainFrame &&
        boxMode === "gesture" && session === boxSession) boxHovered = hovering === true;
  });
  handle("drop", (inputs, session, sender) => enqueue(inputs, sender === box.webContents ? session : null), windows);
  handle("choose", async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openFile", "multiSelections"], filters: filters() });
    return result.canceled ? null : enqueue(result.filePaths);
  });
  handle("folder-import-status", () => folderImport.status());
  handle("choose-import-folder", async () => {
    if (folderImport.status() || pickingFolder) return folderImport.status();
    pickingFolder = true;
    try {
      const picked = await dialog.showOpenDialog(mainWindow, { title: t("chooseImportFolder"), properties: ["openDirectory"] });
      return picked.canceled || quitting ? null : folderImport.start(picked.filePaths[0]);
    } finally { pickingFolder = false; }
  });
  handle("preview-folder-import", (id, input) => folderImport.preview(id, importOptions(input)));
  handle("commit-folder-import", (id, input) => folderImport.import(id, importOptions(input)));
  handle("dismiss-folder-import", id => folderImport.dismiss(id));
  handle("check-updates", () => updates?.check());
  handle("install-update", () => {
    if (folderImport.status()?.phase === "committing") throw new Error(t("updateImportBusy"));
    if (!updates?.prepareInstall()) return;
    installUpdateOnQuit = true;
    quitting = true;
    setImmediate(() => app.quit());
  });
  handle("settings", () => ({
    appVersion: app.getVersion(),
    updateStatus: updates?.status(),
    ...drawerPreferences(),
    vision: model.publicSettings(),
    modelStatus: modelStatus(),
    taggingPaused: queue.paused,
    modelSource: model.source(),
    cloudVision: model.cloudSettings(),
    cloudProfiles: model.cloudProfiles(),
    cloudProviders,
    localModels,
    localModel: model.selectedLocal(),
    ollamaVersion: runtimeVersion,
    gesture: !!stopWatching,
    gestureError: gestureError(),
    tagging: library.taggingPreferences(),
    interfaceMotion: true,
  }));
  handle("save-tagging", input => {
    if (!tagging.valid(input)) throw new Error(t("invalidTagging"));
    const previous = library.taggingPreferences();
    const preferences = tagging.normalize(input);
    library.saveSetting(tagging.key, preferences);
    if (preferences.language !== previous.language) updateLanguage(preferences.language);
    return preferences;
  });
  const saveModel = async (input, signal, runtime) => {
    const selected = await model.save(input, fs.readFileSync(icon), signal, runtime);
    send(mainWindow, "tagger:config-error", "");
    changed();
    queue.kick();
    return selected;
  };
  handle("save-model", input => saveModel(input));
  handle("test-model", input => model.test(input, fs.readFileSync(icon)));
  handle("open-local-logs", async () => {
    const directory = await ollama.logDirectory(library.setting("localOllamaManaged", false));
    const error = await shell.openPath(directory);
    if (error) throw new Error(t("logFolderFailed"));
  });
  handle("open-provider-key", id => {
    const url = cloudProviders.find(provider => provider.id === id)?.keyUrl;
    if (url) return shell.openExternal(url);
  });
  handle("local-model-inventory", async () => {
    const managed = library.setting("localOllamaManaged", false);
    // A paused queue never starts Ollama. Read the saved model store on demand
    // through /api/tags, which does not load a model or start any analysis.
    const configuredLocal = model.source() === "local" && !!model.publicSettings();
    const runtime = managed || configuredLocal
      ? await ollama.prepare({ managed, reuseInstalled: managed })
      : await ollama.inspect(false);
    return runtime ? { version: runtime.version, installed: await listLocalModels(runtime.address) } : { installed: [] };
  });
  handle("test-local-network", async id => {
    if (!localModels.some(model => model.id === id)) throw new Error(t("chooseLocalModel"));
    const localCheck = async () => {
      const start = performance.now();
      const runtime = await ollama.inspect(library.setting("localOllamaManaged", false));
      const reachable = runtime && await listLocalModels(runtime.address, AbortSignal.timeout(2500)).then(() => true, () => false);
      return { id: "local", reachable: !!reachable, ...(reachable && { ms: Math.round(performance.now() - start) }) };
    };
    const results = await Promise.all([
      localCheck(),
      ollama.testSources(),
      probeModelNetwork((url, options) => net.fetch(url, options), id),
    ]);
    return results.flat();
  });
  handle("download-local-model", async id => {
    if (localDownload) throw new Error(t("modelAlreadyDownloading"));
    if (!localModels.some(model => model.id === id)) throw new Error(t("chooseLocalModel"));
    const controller = new AbortController();
    const { signal } = controller;
    const status = (message, progress, localized) => {
      if (!signal.aborted) send(mainWindow, "tagger:local-model-status", { message: localized || message, progress });
    };
    const task = (async () => {
      const managed = library.setting("localOllamaManaged", false);
      const options = { signal, status, download: true };
      let runtime = await ollama.prepare({ ...options, managed, reuseInstalled: managed });
      const useManaged = async () => {
        emitStatus(status, "connectingManaged");
        runtime = await ollama.prepare({ ...options, managed: true, installedVersion: runtime.version });
      };
      const pull = () => downloadLocalModel(id, signal, runtime.address, status);
      const lostConnection = ["OLLAMA_UNAVAILABLE", "OLLAMA_PULL_CONNECT", "OLLAMA_PULL_DISCONNECTED"];
      const failedRoute = ["OLLAMA_PULL_ROUTE", "OLLAMA_PULL_NETWORK", "OLLAMA_PULL_IDLE"];
      let reconnected = false;
      for (;;) {
        try {
          if (!runtime.managed && !(await listLocalModels(runtime.address, signal)).includes(id) &&
              (await ollama.hasManagedData() || await hasModelFakeIp())) {
            await useManaged();
          }
          await pull();
          throwIfAborted(signal);
          emitStatus(status, "enablingLocal");
          return await saveModel({ source: "local", model: id }, signal, runtime);
        } catch (error) {
          throwIfAborted(signal);
          if (!runtime.managed && [...lostConnection, ...failedRoute].includes(error.code)) {
            await useManaged();
          } else if (!reconnected && lostConnection.includes(error.code)) {
            reconnected = true;
            emitStatus(status, "reconnecting");
            runtime = await ollama.reconnect(runtime, options);
          } else {
            throw error;
          }
        }
      }
    })();
    localDownload = { controller, task };
    changed();
    try { return await task; }
    finally { localDownload = null; changed(); }
  });
  handle("cancel-local-download", () => { localDownload?.controller.abort(); });
  handle("set-drawer-enabled", enabled => {
    if (typeof enabled !== "boolean") throw new Error(t("actionUnavailable"));
    library.saveSetting(drawerEnabledSetting, enabled);
    drawerEnabled = enabled;
    if (enabled) startDrawerShortcut();
    else {
      stopDrawerShortcut();
      if (!drawerDragging) assetDrawer?.hide();
    }
    updateTrayMenu();
    return drawerPreferences();
  });
  handle("gesture", enabled => {
    library.saveSetting("shiftDrop", enabled === true);
    startGesture();
    if (gestureFailed) throw new Error(gestureError());
  });
  handle("open-feedback", () => {
    const { feedbackUrl } = require("./feedback.json");
    if (!feedbackUrl) throw new Error(t("unavailableFeedback"));
    const url = new URL(feedbackUrl);
    if (url.protocol !== "https:" || !["wj.qq.com", "wj.tencent.com"].includes(url.hostname) || url.username || url.password) {
      throw new Error(t("invalidFeedback"));
    }
    return shell.openExternal(url.href);
  });
  handle("cancel", id => queue.cancel(id));
  handle("retry", async id => {
    if (await library.retry(id)) { changed(); covers.kick(); queue.kick(); }
  });
  handle("pause-tagging", paused => queue.setPaused(paused === true));
  handle("remove", async input => {
    const ids = [...new Set((Array.isArray(input) ? input : [input]).filter(id => Number.isSafeInteger(id) && id > 0))];
    if (!ids.length) return { count: 0 };
    const count = await queue.removeVideos(ids);
    if (!count) return { count };
    if (relinkSearch && ids.includes(relinkSearch.id)) stopRelinkSearch();
    clearTimeout(undoTimer);
    undoRemoval = randomUUID();
    undoTimer = setTimeout(() => {
      undoRemoval = undefined;
      library.discardRemoval();
    }, 15_000);
    undoTimer.unref();
    changed();
    return { count, token: undoRemoval };
  });
  handle("undo-remove", token => {
    if (!undoRemoval || token !== undoRemoval) return 0;
    const count = library.undoRemoval();
    clearTimeout(undoTimer);
    undoRemoval = undefined;
    if (count) { changed(); covers.kick(); queue.kick(); }
    return count;
  });
  handle("search-relink", searchRelink);
  handle("cancel-relink-search", requestId => {
    if (relinkSearch?.requestId === requestId) stopRelinkSearch();
  });
  handle("relink", async (id, candidatePath) => {
    if (relinkSearch?.id === id) stopRelinkSearch();
    if (candidatePath === null) {
      const picked = await dialog.showOpenDialog(mainWindow, { properties: ["openFile"], filters: filters() });
      if (picked.canceled) return false;
      [candidatePath] = picked.filePaths;
    }
    const linked = await library.relink(id, candidatePath);
    if (linked) { changed(); covers.kick(); }
    return linked;
  });
  handle("reveal", async (id, requestedPath) => {
    const item = library.get(id);
    if (!item) throw new Error(t("relinkMissing"));
    const file = typeof requestedPath === "string"
      ? (await library.locations(item)).find(source => source.path === requestedPath && source.available)?.path
      : (await library.resolveSource(item))?.path;
    if (!file || !await fileAvailable(file)) {
      if (typeof requestedPath !== "string") return showRelink(item);
      throw new Error(t("relinkMissing"));
    }
    shell.showItemInFolder(file);
  });
  const play = async id => {
    const original = library.get(id);
    if (!original) throw new Error(t("videoMissing"));
    const item = await library.resolveSource(original);
    if (!item || !await fileAvailable(item.path)) return showRelink(original);
    const error = await shell.openPath(item.path);
    if (error) throw new Error(t("externalPlayerFailed"));
  };
  handle("play", play);
  handle("preview-open", async id => {
    const original = library.get(id);
    if (!original) throw new Error(t("videoMissing"));
    const item = await library.resolveSource(original);
    if (!item || !await fileAvailable(item.path)) return showRelink(original);
    await videoPreview.open(item);
    return true;
  });
  handle("preview-close", () => videoPreview.close(), [() => mainWindow, () => videoPreview.window()]);
  handle("preview-play", play, [() => videoPreview.window()]);
}

async function initialize() {
  Menu.setApplicationMenu(null);
  const data = app.getPath("userData");
  fs.mkdirSync(data, { recursive: true });
  library = new Library(path.join(data, "library.sqlite"));
  drawerEnabled = library.setting(drawerEnabledSetting, true);
  const { language } = library.taggingPreferences();
  setLanguage(language);
  const temporary = path.join(data, "frames");
  // A previous process may have been killed while it owned these temporary frames.
  await fs.promises.rm(temporary, { recursive: true, force: true }).catch(() => {});
  ollama = createOllamaRuntime({
    directory: data,
    request: (url, options) => net.fetch(url, options),
    resolveProxy: url => session.defaultSession.resolveProxy(url),
  });
  model = createModelSettings(library, safeStorage, async signal => {
    const managed = library.setting("localOllamaManaged", false);
    const runtime = await ollama.prepare({ signal, managed, reuseInstalled: managed });
    return runtime.address;
  });
  const tools = mediaTools(packaged, process.resourcesPath);
  const systemThumbnail = process.platform === "win32" ? async file => {
    const image = await nativeImage.createThumbnailFromPath(file, { width: 384, height: 384 });
    return image.isEmpty() ? null : image.toJPEG(86);
  } : null;
  covers = new Covers(library, tools, temporary, coverChanged, systemThumbnail);
  folderImport = new FolderImport(library, status => send(mainWindow, "tagger:folder-import-status", status), () => {
    changed();
    covers.kick();
    queue.kick();
  });
  playback = createPlayback(tools);
  queue = new Queue({
    library, model, temporary, tools,
    onChange: changed, onConfigError: message => send(mainWindow, "tagger:config-error", message),
  });
  protocol.handle("tagger", async request => {
    const url = new URL(request.url);
    const id = /^\/(\d+)$/.exec(url.pathname);
    if (id && ["video", "compatible", "preview"].includes(url.hostname)) {
      return playback.serve(request, await library.resolveSource(library.get(Number(id[1]))), url.hostname);
    }
    const thumbnail = url.hostname === "thumb" && id && library.thumb(Number(id[1]));
    return thumbnail
      ? new Response(thumbnail, { headers: { "content-type": "image/jpeg" } })
      : new Response(null, { status: 404 });
  });
  mainWindow = newWindow({
    width: 1140, height: 760, minWidth: 720, minHeight: 480,
    backgroundColor: "#1f1f1f",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#1f1f1f", symbolColor: "#c4c4c4", height: 43 },
    title: "ClipDen",
  });
  videoPreview = createPreview({ parent: mainWindow, icon: appIcon, language });
  mainWindow.on("hide", stopRelinkSearch);
  mainWindow.webContents.on("render-process-gone", stopRelinkSearch);
  mainWindow.webContents.on("did-start-loading", stopRelinkSearch);
  mainWindow.on("close", event => {
    if (!quitting) { event.preventDefault(); mainWindow.hide(); }
  });
  box = newWindow({
    ...bounds, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, focusable: false, skipTaskbar: true, hasShadow: false, title: t("dropBoxTitle"),
  });
  // Let the renderer clear the previous frame while the native window is hidden.
  box.webContents.setBackgroundThrottling(false);
  box.on("close", event => {
    if (!quitting) { event.preventDefault(); hideBox(); }
  });
  startUpdates();
  registerActions();
  await Promise.all([
    mainWindow.loadFile(path.join(ui, "library.html"), { query: { lang: language } }),
    box.loadFile(path.join(ui, "drop.html"), { query: { lang: language } }),
  ]);
  if (drawerEnabled) startDrawerShortcut();
  tray = new Tray(appIcon);
  tray.setToolTip("ClipDen");
  updateTrayMenu();
  tray.on("double-click", showMain);
  startGesture();
  changed();
  showMain();
  covers.kick();
  queue.kick();
}

// Electron scopes its singleton to userData at the time the lock is acquired.
// Dev and packaged builds must share that lock even with separate libraries,
// otherwise both watch Shift and display a box for the same native drag.
fs.mkdirSync(oldProfile, { recursive: true });
app.setPath("userData", oldProfile);
const primaryInstance = app.requestSingleInstanceLock();
app.setPath("userData", profile);

if (!primaryInstance) {
  console.info("ClipDen 已在运行，已唤起现有窗口。若要启动开发版，请先从托盘退出已有的 ClipDen，再运行 npm.cmd start。");
  // No windows or services exist yet; exit before Chromium opens the busy cache.
  app.exit(0);
} else {
  app.on("second-instance", showMain);
  app.on("window-all-closed", () => {});
  app.on("before-quit", event => {
    quitting = true;
    stopRelinkSearch();
    clearTimeout(undoTimer);
    stopDrawerShortcut();
    if (shutdownReady || !queue) return;
    event.preventDefault();
    if (shutdownTask) return;
    localDownload?.controller.abort();
    stopWatching?.();
    clearTimeout(hideTimer);
    clearTimeout(startUpdateTimer);
    clearInterval(updateTimer);
    updateNotification?.close();
    videoPreview?.destroy();
    playback.stop();
    shutdownTask = Promise.allSettled([
      queue.stop(), covers.stop(), folderImport.stop(), localDownload?.task, ollama.stop(), updates?.stop(),
    ]).then(async () => {
      library.close();
      if (installUpdateOnQuit) {
        try {
          await updates.verifyInstaller();
          shutdownReady = true;
          updates.install();
          return;
        } catch (error) {
          console.warn("ClipDen update install:", error.message);
          dialog.showErrorBox("ClipDen", t("updateVerificationFailed"));
          app.relaunch();
        }
      }
      shutdownReady = true;
      app.quit();
    });
  });
  app.whenReady().then(initialize).catch(error => {
    console.error(error);
    dialog.showErrorBox("ClipDen", t("startupFailed", { reason: format(error.localized || error.message) }));
    app.quit();
  });
}
