"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

test("the Windows fallback opens once per Ctrl+Shift+F8 press and ignores the IME chords", () => {
  let keys = new Set();
  let tick;
  let stopped = false;
  let opens = 0;
  const module = { exports: {} };
  runInNewContext(readFileSync(require.resolve("../src/drawer-shortcut"), "utf8"), {
    module,
    require: () => ({ load: () => ({ func: () => code => keys.has(code) ? -32768 : 0 }) }),
    setInterval: callback => { tick = callback; return 1; },
    clearInterval: id => { stopped = id === 1; },
  });
  const { drawerShortcut, watchDrawerShortcut } = module.exports;
  const sample = (...pressed) => { keys = new Set(pressed); tick(); };

  assert.equal(drawerShortcut, "Ctrl+Shift+F8");
  const stop = watchDrawerShortcut(() => { opens++; });
  sample(0x77);
  sample();
  sample(0x11, 0x12, 0x20);
  sample();
  sample(0x11, 0x12, 0x10, 0x20);
  sample();
  sample(0x11, 0x12, 0x10, 0x77);
  sample();
  sample(0x11, 0x10, 0x5b, 0x77);
  sample();
  assert.equal(opens, 0, "IME and unrelated combinations must be ignored");

  sample(0x11, 0x10, 0x77);
  tick();
  tick();
  assert.equal(opens, 1);
  sample(0x11, 0x10);
  sample(0x11, 0x10, 0x77);
  assert.equal(opens, 2);
  stop();
  assert.equal(stopped, true);
});
