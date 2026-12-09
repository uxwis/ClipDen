"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

test("different ClipDen data profiles share one application and one Shift watcher", { timeout: 25000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-instance-"));
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.process.exitCode !== null) continue;
      await fs.writeFile(child.quitFile, "quit");
      await Promise.race([child.exit, new Promise(resolve => setTimeout(resolve, 2000))]);
      if (child.process.exitCode === null) child.process.kill();
      await child.exit;
    }
    await fs.rm(directory, { recursive: true, force: true });
  });
  function start(profile) {
    const child = { messages: [], output: "" };
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    child.quitFile = path.join(directory, profile + "-" + children.length + ".quit");
    child.process = spawn(require("electron"), [path.join(__dirname, "..", "scripts", "test-fixtures", "instance.cjs"), directory, profile, child.quitFile], {
      env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    child.exit = new Promise((resolve, reject) => {
      child.process.once("error", reject);
      child.process.once("exit", code => resolve(code));
    });
    let pending = "";
    child.process.stdout.on("data", bytes => {
      child.output += bytes;
      pending += bytes;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) if (line.startsWith("INSTANCE ")) child.messages.push(JSON.parse(line.slice(9)));
    });
    child.process.stderr.on("data", bytes => { child.output += bytes; });
    children.push(child);
    return child;
  }
  async function until(check, child, label) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      const value = check();
      if (value) return value;
      if (child.process.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail(label + "\n" + child.output);
  }

  const first = start("packaged-profile");
  const ready = await until(() => first.messages.find(event => event.type === "ready"), first, "First profile must start");
  assert.equal(ready.profile, path.join(directory, "packaged-profile"));
  assert.equal(ready.windows, 2);

  const second = start("dev-profile");
  await until(() => second.process.exitCode !== null || second.messages.some(event => event.type === "ready"), second,
    "Second profile must exit without starting its own watcher");
  assert.ok(!second.messages.some(event => event.type === "ready"), "Both profiles started a Shift watcher:\n" + second.output);
  assert.equal(await second.exit, 0);
  assert.match(second.output, /ClipDen 已在运行.*托盘.*npm\.cmd start/);
  await until(() => first.messages.some(event => event.type === "second"), first, "Repeated launch must reach the original app");

  await fs.writeFile(first.quitFile, "quit");
  await until(() => first.process.exitCode !== null, first, "First app must quit and release the shared lock");
  assert.equal(await first.exit, 0);
  const next = start("dev-profile");
  const nextReady = await until(() => next.messages.find(event => event.type === "ready"), next, "Development profile must start after the first app quits");
  assert.equal(nextReady.profile, path.join(directory, "dev-profile"));
  assert.equal(nextReady.windows, 2);
  const repeated = start("packaged-profile");
  await until(() => repeated.process.exitCode !== null || repeated.messages.some(event => event.type === "ready"), repeated,
    "Packaged profile must also defer to the development instance");
  assert.ok(!repeated.messages.some(event => event.type === "ready"));
  assert.equal(await repeated.exit, 0);
});
