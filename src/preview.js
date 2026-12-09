"use strict";

const path = require("node:path");
const { BrowserWindow } = require("electron");
const { t } = require("../ui/i18n");

function createPreview({ parent, icon, language }) {
  let window;
  let ready;
  let version = 0;

  function syncBounds() {
    if (window && !window.isDestroyed() && !parent.isDestroyed() && !window.isFullScreen()) {
      window.setBounds(parent.getContentBounds());
    }
  }

  function close(focusParent = true) {
    version++;
    if (window && !window.isDestroyed()) {
      window.webContents.send("tagger:preview-closed");
      if (window.isFullScreen()) window.setFullScreen(false);
      window.hide();
    }
    if (!parent.isDestroyed()) {
      parent.webContents.send("tagger:preview-closed");
      if (focusParent && parent.isVisible() && !parent.isMinimized()) parent.focus();
    }
  }

  function destroy() {
    close(false);
    const previous = window;
    window = null;
    ready = null;
    if (previous && !previous.isDestroyed()) previous.destroy();
  }

  async function open(item) {
    const current = ++version;
    if (!window) {
      const created = new BrowserWindow({
        ...parent.getContentBounds(),
        parent, modal: true, show: false, frame: false, transparent: true,
        resizable: false, movable: false, skipTaskbar: true, hasShadow: false,
        backgroundColor: "#00000000", icon, title: t("playerTitle"),
        webPreferences: {
          preload: path.join(__dirname, "preview-preload.js"), sandbox: true, contextIsolation: true,
        },
      });
      window = created;
      created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      created.webContents.on("will-navigate", event => event.preventDefault());
      created.webContents.on("render-process-gone", destroy);
      created.on("leave-full-screen", syncBounds);
      created.on("close", event => { event.preventDefault(); close(); });
      created.on("closed", () => {
        if (window === created) {
          window = null;
          ready = null;
          version++;
          if (!parent.isDestroyed()) parent.webContents.send("tagger:preview-closed");
        }
      });
      ready = created.loadFile(path.join(__dirname, "../ui/player.html"), { query: { lang: language } });
    }
    try {
      await ready;
    } catch (error) {
      if (current === version) destroy();
      throw error;
    }
    if (current !== version || !window || window.isDestroyed()) return;
    syncBounds();
    window.webContents.send("tagger:language", language);
    window.webContents.send("tagger:preview-item", item);
    window.show();
  }

  parent.on("move", syncBounds);
  parent.on("resize", syncBounds);
  parent.on("hide", () => close(false));
  parent.on("minimize", () => close(false));
  parent.on("closed", destroy);
  function setLanguage(value) {
    language = value;
    if (window && !window.isDestroyed()) {
      window.setTitle(t("playerTitle"));
      window.webContents.send("tagger:language", language);
    }
  }

  return { open, close, destroy, setLanguage, window: () => window };
}

module.exports = { createPreview };
