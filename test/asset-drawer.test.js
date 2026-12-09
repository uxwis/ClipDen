"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

for (const [shortcutState, description] of [
  ["available", "the asset drawer finds videos, drags originals, restores the query and offers relinking"],
  ["occupied", "the tray menu opens the asset drawer when its shortcut is occupied"],
]) {
  test(description, { timeout: 30_000 }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-asset-drawer-"));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const fixture = path.join(__dirname, "../scripts/test-fixtures/asset-drawer.cjs");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await promisify(execFile)(require("electron"), [fixture, directory, shortcutState], { env, windowsHide: true, timeout: 25_000 });
    assert.match(result.stdout, /ASSET_DRAWER_PASS/);
  });
}
