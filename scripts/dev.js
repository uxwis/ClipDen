"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const env = { ...process.env };
env.VIDEO_TAGGER_PROFILE ||= path.join(root, ".cache", "dev-profile");
// Launch the Electron app even from shells started by another Electron app.
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(require("electron"), [root], { cwd: root, env, stdio: "inherit" });
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", (code, signal) => {
  if (signal) console.error("ClipDen 启动进程被终止：" + signal);
  process.exitCode = code ?? 1;
});
