"use strict";

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { promisify } = require("node:util");

test("folder imports scan in the background, queue tagging and play MOV files with PNG frames", { timeout: 25_000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-folder-ui-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const fixture = path.join(__dirname, "../scripts/test-fixtures/folder-import.cjs");
  const result = await promisify(execFile)(require("electron"), [fixture, directory],
    { env, windowsHide: true, timeout: 20_000 });
  assert.match(result.stdout, /FOLDER_IMPORT_PASS/);
});
