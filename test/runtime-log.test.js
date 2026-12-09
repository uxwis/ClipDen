"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createRuntimeLog } = require("../src/runtime-log");
const { createOllamaRuntime } = require("../src/ollama-windows");

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-log-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test("runtime logs preserve split UTF-8 errors, flush final output, and redact private URLs", async t => {
  const file = path.join(await fixture(t), "logs", "ollama.log");
  const log = createRuntimeLog(file);
  const bytes = Buffer.from("显卡错误 CUDA: https://user:password@proxy.invalid/path?signature=secret\n");
  log.write("stderr", bytes.subarray(0, 2));
  log.write("stderr", bytes.subarray(2, 41));
  log.write("stderr", bytes.subarray(41));
  log.write("stdout", Buffer.from("runner exit without newline"));
  log.close();
  const content = await fs.readFile(file, "utf8");
  assert.match(content, /显卡错误 CUDA: \[地址\]/);
  assert.match(content, /runner exit without newline/);
  assert.ok(!/password|signature|secret|�/.test(content));
});

test("runtime log rotation bounds disk use and keeps only the latest backup", async t => {
  const directory = await fixture(t);
  const file = path.join(directory, "ollama.log");
  const log = createRuntimeLog(file, { maxBytes: 512 });
  for (let index = 0; index < 60; index++) log.write("stderr", Buffer.from(index + ": " + "a".repeat(80) + "\n"));
  log.close();
  assert.ok((await fs.stat(file)).size <= 512);
  assert.ok((await fs.stat(file + ".1")).size <= 512);
  assert.deepEqual((await fs.readdir(directory)).sort(), ["ollama.log", "ollama.log.1"]);
  assert.match(await fs.readFile(file, "utf8"), /59:/);
});

test("unwritable logs and oversized lines do not stop inference", async t => {
  const directory = await fixture(t);
  const blocker = path.join(directory, "file");
  await fs.writeFile(blocker, "blocking directory creation");
  const disabled = createRuntimeLog(path.join(blocker, "ollama.log"));
  assert.doesNotThrow(() => { disabled.write("stderr", Buffer.from("CUDA error\n")); disabled.close(); });
  const file = path.join(directory, "oversized.log");
  const log = createRuntimeLog(file);
  log.write("stderr", Buffer.from("a".repeat(100_000)));
  log.write("stderr", Buffer.from("\nlast error\n"));
  log.close();
  assert.ok((await fs.stat(file)).size < 9000);
  assert.match(await fs.readFile(file, "utf8"), /last error/);
});

test("opening external Ollama logs uses its Windows directory without starting a server", async t => {
  const directory = await fixture(t);
  const external = path.join(directory, "Ollama");
  await fs.mkdir(external);
  const previousLocal = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = directory;
  t.after(() => {
    if (previousLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = previousLocal;
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ version: "0.40.15" }));
  const runtime = createOllamaRuntime({ directory: path.join(directory, "profile") });
  t.after(() => runtime.stop());
  assert.equal(await runtime.logDirectory(false), external);
});
