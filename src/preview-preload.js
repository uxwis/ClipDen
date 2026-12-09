"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke("tagger:" + channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

contextBridge.exposeInMainWorld("preview", {
  close: () => call("preview-close"),
  play: id => call("preview-play", id),
  onItem: callback => ipcRenderer.on("tagger:preview-item", (_event, item) => callback(item)),
  onClose: callback => ipcRenderer.on("tagger:preview-closed", callback),
  onLanguage: callback => ipcRenderer.on("tagger:language", (_event, language) => callback(language)),
});
