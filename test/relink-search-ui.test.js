"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

test("missing videos can be found, canceled and relinked from the library", { timeout: 30_000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-relink-ui-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const fixture = path.join(__dirname, "../scripts/test-fixtures/relink-search.cjs");
  const result = await promisify(execFile)(require("electron"), [fixture, directory],
    { env, windowsHide: true, timeout: 25_000 });
  assert.match(result.stdout, /RELINK_SEARCH_PASS/);
});
