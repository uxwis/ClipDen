"use strict";

const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const env = { ...process.env };
env.VIDEO_TAGGER_PROFILE ||= path.join(root, ".cache", "dev-profile");
// Launch the Electron app even from shells started by another Electron app.
delete env.ELECTRON_RUN_AS_NODE;

async function devExecutable() {
  const electron = require("electron");
  if (process.platform !== "win32") return electron;
  const { productName, version } = require("../package.json");
  const iconPath = path.join(root, "ui", "icon.ico");
  const key = createHash("sha256").update(require("electron/package.json").version)
    .update(version).update(productName).update(await fs.readFile(iconPath)).digest("hex").slice(0, 16);
  const cache = path.join(root, ".cache", "dev-runtime");
  const target = path.join(cache, key);
  const executable = path.join(target, productName + ".exe");
  if (await fs.access(executable).then(() => true, () => false)) return executable;

  await fs.mkdir(cache, { recursive: true });
  const staging = await fs.mkdtemp(path.join(cache, key + "-"));
  if (path.dirname(staging) !== cache || path.dirname(target) !== cache) throw new Error("Invalid runtime cache path.");
  try {
    await fs.cp(path.dirname(electron), staging, { recursive: true, filter: file => file !== electron });
    const file = path.join(staging, productName + ".exe");
    await fs.copyFile(electron, file);
    const { editWindowsResources } = require("app-builder-lib/out/util/resEdit");
    await editWindowsResources({
      file, iconPath, fileVersion: version, productVersion: version,
      versionStrings: { FileDescription: productName, ProductName: productName, InternalName: productName,
        OriginalFilename: productName + ".exe" },
    });
    try { await fs.rename(staging, target); }
    catch (error) {
      if (!await fs.access(executable).then(() => true, () => false)) throw error;
    }
    return executable;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

module.exports = devExecutable;
if (require.main === module) devExecutable().then(executable => {
  const child = spawn(executable, [root], { cwd: root, env, stdio: "inherit" });
  child.on("error", error => { console.error(error.message); process.exitCode = 1; });
  child.on("exit", (code, signal) => {
    if (signal) console.error("ClipDen 启动进程被终止：" + signal);
    process.exitCode = code ?? 1;
  });
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
