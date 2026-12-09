"use strict";

const assert = require("node:assert/strict");

module.exports = async function verifyPalette({ js, until }) {
  await until(() => js("document.querySelector('.card .tag')"), "Video tags did not load");
  const chipFill = () => js("getComputedStyle(document.querySelector('.card .tag')).backgroundColor");
  assert.equal(await chipFill(), "color(srgb 0.158431 0.220392 0.178431)");

  await js("document.querySelector('#view-switch').click()");
  await until(() => js("document.querySelectorAll('.tag-tile').length === 2"), "Tag directory did not load");
  assert.equal(await js("getComputedStyle(document.querySelector('.tag-shape path')).fill"), "rgb(60, 101, 70)");

  await js("document.querySelector('.tag-tile[data-tag=\"森林\"]').click()");
  await until(() => js("document.getElementById('page-title').textContent === '森林'"), "Tag filter did not open");
  await js("document.querySelector('.card').click()");
  await until(() => js("document.querySelector('.detail-tags .tag')"), "Video details did not show the tags");
  assert.equal(await js("getComputedStyle(document.querySelector('.detail-tags .tag')).backgroundColor"), await chipFill());

  await js("document.querySelector('#app-menu-trigger').click(); document.querySelector('#settings-trigger').click()");
  await until(() => js("document.querySelector('#settings-dialog').open"), "Settings did not open");
  assert.equal(await js("Boolean(document.querySelector('input[name=\"tag-palette\"]'))"), false);
};
