"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

test("successive Shift drags never show the previous drop frame", { timeout: 20000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-drop-reveal-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const fixture = path.join(__dirname, "../scripts/test-fixtures/drop-reveal.cjs");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    await promisify(execFile)(require("electron"), [fixture, profile], { env, timeout: 15000, windowsHide: true });
  } catch (error) {
    assert.fail(error.stderr || error.message);
  }
});
