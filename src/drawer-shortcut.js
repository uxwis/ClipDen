"use strict";

const drawerShortcut = "Ctrl+Shift+F8";
const f8 = 0x77;

function watchDrawerShortcut(open) {
  const user32 = require("koffi").load("user32.dll");
  const keyState = user32.func("GetAsyncKeyState", "short", ["int"]);
  const down = code => keyState(code) < 0;
  let f8WasDown = down(f8);

  // Watch only the registered chord. This also opens the drawer if the OS
  // accepts the registration but Electron does not receive its notification.
  const timer = setInterval(() => {
    const f8Down = down(f8);
    const pressed = f8Down && !f8WasDown;
    f8WasDown = f8Down;
    if (pressed && down(0x11) && down(0x10) && !down(0x12) && !down(0x5b) && !down(0x5c)) open();
  }, 16);
  return () => clearInterval(timer);
}

module.exports = { drawerShortcut, watchDrawerShortcut };
