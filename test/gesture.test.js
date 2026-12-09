"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

test("a desktop Shift drag reveals once, stays anchored in both directions, and resets for the next drag", () => {
  const keys = new Set();
  let pointer = { x: 800, y: 500 };
  let tick;
  let cursorReads = 0;
  const events = [];
  const win32 = {
    GetAsyncKeyState: code => keys.has(code) ? -32768 : 0,
    GetSystemMetrics: code => code === 23 ? 0 : 4,
    GetForegroundWindow: () => 11n,
    WindowFromPoint: () => 10n,
    GetCursorPos: at => { Object.assign(at, pointer); return 1; },
    GetClassNameA: (hwnd, buffer) => buffer.write(hwnd === 10n ? "SHELLDLL_DefView" : "Progman"),
    GetAncestor: (hwnd, which) => hwnd === 10n ? (which === 2 ? 11n : null) : hwnd,
  };
  const koffi = {
    load: () => ({ func: name => win32[name] }),
    struct: value => value, pointer: value => value, out: value => value,
  };
  const module = { exports: {} };
  runInNewContext(readFileSync(require.resolve("../src/gesture"), "utf8"), {
    require: () => koffi, module, Buffer,
    setInterval: callback => { tick = callback; },
  });
  module.exports.watchExplorerDrag({
    cursor: () => { cursorReads++; return { ...pointer }; },
    reveal: at => events.push({ type: "reveal", ...at }),
    release: () => events.push({ type: "release" }),
    cancel: () => events.push({ type: "cancel" }),
    dropWindow: () => null,
  });

  keys.add(0x01);
  keys.add(0x10);
  tick();
  pointer = { x: 820, y: 500 };
  tick();
  const anchor = { type: "reveal", x: 820, y: 500 };
  assert.deepEqual(events, [anchor]);
  for (pointer of [
    { x: 1000, y: 500 }, { x: 1900, y: 800 }, { x: 2200, y: 600 },
    { x: 400, y: 500 }, { x: -1000, y: -200 }, { x: 820, y: 500 },
  ]) tick();
  assert.deepEqual(events, [anchor]);
  assert.equal(cursorReads, 1, "The anchor must only be read when the box first appears.");

  keys.delete(0x10);
  tick();
  keys.add(0x10);
  tick();
  assert.deepEqual(events, [anchor, { type: "release" }]);
  keys.delete(0x01);
  tick();
  keys.add(0x01);
  tick();
  pointer = { x: 600, y: 400 };
  tick();
  assert.deepEqual(events.at(-1), { type: "reveal", x: 600, y: 400 });
  assert.equal(cursorReads, 2);
  keys.add(0x1B);
  tick();
  tick();
  assert.deepEqual(events.at(-1), { type: "cancel" });
  assert.equal(cursorReads, 2);
});
