"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(require("electron"), [path.join(__dirname, "empty-preview.cjs")], {
  // This is the visible preview app. SW_HIDE would hide its first native window
  // on Windows even though BrowserWindow.show() and capturePage() both succeed.
  cwd: root, env, stdio: "inherit", windowsHide: false,
});
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
