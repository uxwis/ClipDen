"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dropLayout } = require("../src/drop-layout");

const display = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
};

test("cross-screen drops keep the artwork on its original screen and capture the whole desktop", () => {
  const secondary = {
    bounds: { x: -2560, y: -200, width: 2560, height: 1440 },
    workArea: { x: -2512, y: -200, width: 2512, height: 1440 },
  };
  for (const [initial, anchor] of [
    [display, { x: 960, y: 540 }],
    [secondary, { x: -2500, y: -190 }],
    [secondary, { x: -10, y: 1230 }],
  ]) {
    const local = dropLayout(anchor, initial);
    const desktop = dropLayout(anchor, initial, [secondary, display]);
    assert.deepEqual(desktop.bounds, { x: -2560, y: -200, width: 4480, height: 1440 });
    assert.equal(desktop.position.x + desktop.bounds.x, local.position.x + local.bounds.x);
    assert.equal(desktop.position.y + desktop.bounds.y, local.position.y + local.bounds.y);
    assert.equal(desktop.position.left, local.position.left);
  }
});

test("Shift drops cover the full display regardless of the box position", () => {
  for (const anchor of [{ x: 60, y: 50 }, { x: 960, y: 540 }, { x: 1910, y: 1020 }]) {
    const layout = dropLayout(anchor, display);
    assert.deepEqual(layout.bounds, display.bounds);
    assert.ok(layout.position.x >= 24);
    assert.ok(layout.position.x + 128 <= 1920 - 24);
    assert.ok(layout.position.y >= 24);
    assert.ok(layout.position.y + 128 + 40 <= 1032);
  }
  assert.equal(dropLayout({ x: 960, y: 540 }, display).position.left, false);
  assert.equal(dropLayout({ x: 1910, y: 540 }, display).position.left, true);
});

test("secondary displays use local artwork coordinates and leave taskbars clear", () => {
  const secondary = {
    bounds: { x: -2560, y: -200, width: 2560, height: 1440 },
    workArea: { x: -2512, y: -200, width: 2512, height: 1440 },
  };
  for (const anchor of [{ x: -2500, y: -190 }, { x: -10, y: 1230 }]) {
    const { bounds, position } = dropLayout(anchor, secondary);
    assert.deepEqual(bounds, secondary.bounds);
    assert.ok(position.x >= 48 + 24);
    assert.ok(position.x + 128 <= bounds.width - 24);
    assert.ok(position.y >= 24);
    assert.ok(position.y + 128 + 40 <= bounds.height);
  }
});
