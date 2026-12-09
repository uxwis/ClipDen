"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { app } = require("electron");
const [directory, profile, quitFile] = process.argv.slice(2);
app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = path.join(directory, profile);
let windows = 0;
app.on("browser-window-created", (_event, window) => {
  windows++;
  window.show = window.showInactive = window.focus = () => {};
});
app.on("second-instance", () => console.log("INSTANCE " + JSON.stringify({ type: "second" })));
require("../../src/gesture").watchExplorerDrag = () => {
  console.log("INSTANCE " + JSON.stringify({ type: "ready", profile: app.getPath("userData"), windows }));
  return () => {};
};
const control = setInterval(() => {
  if (!fs.existsSync(quitFile)) return;
  clearInterval(control);
  app.quit();
}, 50);
control.unref();
setTimeout(() => app.exit(1), 30000).unref();
require("../../src/main");
