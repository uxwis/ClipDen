"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

test("normal app empty states animate with app motion enabled, including search and reduced OS motion", { timeout: 25000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-empty-motion-"));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require("electron"), [path.join(__dirname, "../scripts/test-fixtures/empty-motion.cjs"), directory], {
    env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const exit = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await exit;
    await fs.rm(directory, { recursive: true, force: true });
  });
  let output = "";
  child.stdout.on("data", bytes => { output += bytes; });
  child.stderr.on("data", bytes => { output += bytes; });
  assert.equal(await exit, 0, output);
  assert.match(output, /EMPTY_MOTION_PASS/);
});
