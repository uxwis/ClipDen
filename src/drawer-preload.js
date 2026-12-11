"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke("tagger:drawer-" + channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function subscribe(channel, callback) {
  ipcRenderer.on("tagger:" + channel, (_event, payload) => callback(payload));
}

contextBridge.exposeInMainWorld("assetDrawer", {
  list: (query, batches) => call("list", query, batches),
  startDrag: id => call("drag", id),
  hide: () => call("hide"),
  relink: id => call("relink", id),
  onShown: callback => subscribe("drawer-shown", callback),
  onChange: callback => subscribe("changed", callback),
  onCoverChange: callback => subscribe("cover-changed", callback),
  onLanguage: callback => subscribe("language", callback),
});
