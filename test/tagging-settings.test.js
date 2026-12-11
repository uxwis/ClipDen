"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const run = promisify(execFile);

async function verifySettings(t, modes) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-tagging-ui-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const mode of modes) {
    const result = await run(require("electron"),
      [path.join(__dirname, "../scripts/test-fixtures/tagging-settings.cjs"), directory, mode],
      { env, windowsHide: true, timeout: 12_000 });
    assert.match(result.stdout, /TAGGING_SETTINGS_PASS/);
  }
}

test("Windows settings stay the same size across model sources, expose a hidden shortcut and save the three detail levels", { timeout: 30_000 },
  t => verifySettings(t, ["edit", "reopen"]));

test("tags use the brand colors with a saved legacy palette", { timeout: 15_000 },
  t => verifySettings(t, ["palette"]));

test("a paused ClipDen restart still recognizes the saved Ollama model without downloading or resuming", { timeout: 15_000 },
  t => verifySettings(t, ["paused-model"]));
