"use strict";

// Capture every display so crossing a screen edge never needs to move the box.
// The artwork is anchored once within the work area where the drag began.
function dropLayout(anchor, display, displays = [display]) {
  const { workArea } = display;
  const minX = Math.min(...displays.map(({ bounds }) => bounds.x));
  const minY = Math.min(...displays.map(({ bounds }) => bounds.y));
  const bounds = {
    x: minX,
    y: minY,
    width: Math.max(...displays.map(({ bounds }) => bounds.x + bounds.width)) - minX,
    height: Math.max(...displays.map(({ bounds }) => bounds.y + bounds.height)) - minY,
  };
  const size = 128;
  const margin = 24;
  const right = workArea.x + workArea.width;
  const bottom = workArea.y + workArea.height;
  const left = right - anchor.x < size + 64;
  const x = Math.max(workArea.x + margin, Math.min(
    anchor.x + (left ? -size - 52 : 52), right - size - margin,
  ));
  const y = Math.max(workArea.y + margin, Math.min(
    anchor.y - size / 2, bottom - size - 40,
  ));
  return { bounds, position: { left, x: Math.round(x - bounds.x), y: Math.round(y - bounds.y) } };
}

module.exports = { dropLayout };
