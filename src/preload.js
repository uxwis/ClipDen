"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke("tagger:" + channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function subscribe(channel, callback) {
  ipcRenderer.on("tagger:" + channel, (_event, payload) => callback(payload));
}

contextBridge.exposeInMainWorld("tagger", {
  snapshot: options => call("snapshot", options),
  details: id => call("details", id),
  setDrawerEnabled: enabled => call("set-drawer-enabled", enabled),
  onShowRelink: callback => subscribe("show-relink", callback),
  drop: (files, boxSession = null) => call("drop", files.map(file => webUtils.getPathForFile(file)), boxSession),
  choose: () => call("choose"),
  folderImportStatus: () => call("folder-import-status"),
  onFolderImportStatus: callback => subscribe("folder-import-status", callback),
  chooseImportFolder: () => call("choose-import-folder"),
  previewFolderImport: (id, options) => call("preview-folder-import", id, options),
  commitFolderImport: (id, options) => call("commit-folder-import", id, options),
  dismissFolderImport: id => call("dismiss-folder-import", id),
  settings: () => call("settings"),
  checkUpdates: () => call("check-updates"),
  installUpdate: () => call("install-update"),
  onUpdateStatus: callback => subscribe("update-status", callback),
  saveTagging: preferences => call("save-tagging", preferences),
  saveModel: settings => call("save-model", settings),
  testModel: settings => call("test-model", settings),
  openLocalLogs: () => call("open-local-logs"),
  openProviderKey: id => call("open-provider-key", id),
  downloadLocalModel: id => call("download-local-model", id),
  localModelInventory: () => call("local-model-inventory"),
  testLocalNetwork: id => call("test-local-network", id),
  cancelLocalDownload: () => call("cancel-local-download"),
  gesture: enabled => call("gesture", enabled),
  openFeedback: () => call("open-feedback"),
  cancel: id => call("cancel", id),
  retry: id => call("retry", id),
  remove: ids => call("remove", ids),
  undoRemove: token => call("undo-remove", token),
  pauseTagging: paused => call("pause-tagging", paused),
  pendingWindow: options => call("pending-window", options),
  searchRelink: (id, requestId, fullSearch = false) => call("search-relink", id, requestId, fullSearch),
  cancelRelinkSearch: requestId => call("cancel-relink-search", requestId),
  onRelinkResults: callback => subscribe("relink-results", callback),
  relink: (id, candidatePath = null) => call("relink", id, candidatePath),
  play: id => call("play", id),
  openPreview: id => call("preview-open", id),
  closePreview: () => call("preview-close"),
  reveal: (id, file = null) => call("reveal", id, file),
  onChange: callback => subscribe("changed", callback),
  prioritizeCovers: ids => call("visible-covers", ids),
  onCoverChange: callback => subscribe("cover-changed", callback),
  onPreviewClosed: callback => subscribe("preview-closed", callback),
  boxReady: session => ipcRenderer.send("tagger:box-ready", session),
  boxHover: (session, hovering) => ipcRenderer.send("tagger:box-hover", session, hovering),
  onBoxReset: callback => subscribe("box-reset", callback),
  onBoxShow: callback => subscribe("box-show", callback),
  onBoxDismiss: callback => subscribe("box-dismiss", callback),
  onLanguage: callback => subscribe("language", callback),
  onConfigError: callback => subscribe("config-error", callback),
  onModelSetupNeeded: callback => subscribe("model-setup-needed", callback),
  onLocalModelStatus: callback => subscribe("local-model-status", callback),
});
