"use strict";

// Chromium's native drop event is the sole source of files. Shift release can
// finish the OS drag while the pointer is over ClipDen's active drop target.
function watchExplorerDrag({ cursor, reveal, release, cancel, dropWindow }) {
  const koffi = require("koffi");
  const user32 = koffi.load("user32.dll");
  const point = koffi.struct({ x: "long", y: "long" });
  const key = user32.func("GetAsyncKeyState", "short", ["int"]);
  const metric = user32.func("GetSystemMetrics", "int", ["int"]);
  const foreground = user32.func("GetForegroundWindow", "void *", []);
  const windowAt = user32.func("WindowFromPoint", "void *", [point]);
  const position = user32.func("GetCursorPos", "int", [koffi.out(koffi.pointer(point))]);
  const className = user32.func("GetClassNameA", "int", ["void *", "void *", "int"]);
  const parent = user32.func("GetAncestor", "void *", ["void *", "uint"]);
  const mouseInput = koffi.struct({
    dx: "long", dy: "long", mouseData: "uint", flags: "uint", time: "uint", extraInfo: "uintptr_t",
  });
  // MOUSEINPUT is the largest member of the Win32 INPUT union.
  const input = koffi.struct({ type: "uint", mouse: mouseInput });
  const sendInput = user32.func("SendInput", "uint", ["uint", koffi.pointer(input), "int"]);
  const classBuffer = Buffer.alloc(128);
  const shellViews = new Set(["SHELLDLL_DefView", "SysListView32"]);
  const explorerWindows = new Set(["CabinetWClass", "ExploreWClass", "Progman", "WorkerW"]);
  const down = code => key(code) < 0;
  const windowClass = hwnd => hwnd
    ? classBuffer.toString("ascii", 0, className(hwnd, classBuffer, classBuffer.length))
    : "";
  let wasDown = down(metric(23) ? 0x02 : 0x01);
  let start = null;
  let shown = false;
  let waitingForHover = false;

  function startsInExplorer(at) {
    const rootClass = windowClass(foreground());
    if (!explorerWindows.has(rootClass)) return false;
    const hit = windowAt(at);
    if (!hit || !explorerWindows.has(windowClass(parent(hit, 2)))) return false;
    for (let child = hit; child; child = parent(child, 1)) {
      if (shellViews.has(windowClass(child))) return true;
    }
    return false;
  }

  function finishDrag(primary) {
    const target = dropWindow();
    if (!target || down(0x11) || down(0x12)) return true;
    const at = {};
    if (!position(at)) return true;
    const hit = windowAt(at);
    const root = hit && parent(hit, 2); // GA_ROOT
    const { handle, hovered } = target;
    const address = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    if (!root || koffi.address(root) !== address || !down(primary) || down(0x10) || down(0x1B)) return true;
    // Windows may deliver the first dragover just after the modifier changes.
    if (!hovered) return false;
    const flags = primary === 0x01 ? 0x0004 : 0x0010; // LEFTUP / RIGHTUP
    sendInput(1, { type: 0, mouse: { dx: 0, dy: 0, mouseData: 0, flags, time: 0, extraInfo: 0 } }, koffi.sizeof(input));
    return true;
  }

  const timer = setInterval(() => {
    const primary = metric(23) ? 0x02 : 0x01; // SM_SWAPBUTTON
    const primaryDown = down(primary);
    if (shown && down(0x1B)) {
      cancel();
      shown = false;
      start = null;
    }
    if (!primaryDown) {
      if (shown) release();
      wasDown = shown = false;
      waitingForHover = false;
      start = null;
      return;
    }

    if (shown && !down(0x10)) {
      if (!finishDrag(primary) && !waitingForHover) {
        waitingForHover = true;
        return;
      }
      release();
      shown = false;
      start = null;
      return;
    }
    waitingForHover = false;
    // Keep the first reveal anchored for the entire drag, in either direction.
    if (shown) return;
    if (wasDown && !start) return;
    const at = {};
    if (!position(at)) return;
    if (!wasDown) {
      wasDown = true;
      start = startsInExplorer(at) ? at : null;
      return;
    }
    const moved = Math.abs(at.x - start.x) >= Math.max(10, metric(68)) ||
      Math.abs(at.y - start.y) >= Math.max(10, metric(69));
    if (!moved || !down(0x10) || down(0x11) || down(0x12)) return; // Shift only
    reveal(cursor());
    shown = true;
  }, 24);

  return () => clearInterval(timer);
}

module.exports = { watchExplorerDrag };
