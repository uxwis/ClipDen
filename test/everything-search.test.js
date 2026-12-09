"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { searchEverythingIndex } = require("../src/everything-search");

test("Everything lookup keeps user text out of switches and reads Unicode paths", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-es-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const exe = path.join(directory, "es.exe");
  await fs.writeFile(exe, "");
  const file = path.join(directory, "树林 & 春 2025.MOV");
  const signal = new AbortController().signal;
  const result = await searchEverythingIndex("树林 -exit | 春 2025", signal, {
    directories: [directory],
    async run(command, args, options) {
      assert.equal(command, exe);
      assert.deepEqual(args.slice(-4), ["树林", "exit", "春", "2025"]);
      assert.equal(args.includes("-exit"), false);
      assert.equal(args[args.indexOf("-cp") + 1], "65001");
      assert.equal(options.signal, signal);
      return { stdout: "\uFEFF" + file + "\r\n" };
    },
  });
  assert.deepEqual(result, [file]);
});
