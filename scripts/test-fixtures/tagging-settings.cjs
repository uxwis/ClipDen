"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { setTimeout: pause } = require("node:timers/promises");
const { app, BrowserWindow, net, shell } = require("electron");
const { Library } = require("../../src/library");
const { mediaTools } = require("../../src/media");
const tagging = require("../../ui/tagging-preferences");

const [directory, mode] = process.argv.slice(2);
const profile = path.join(directory, "profile");
const database = path.join(profile, "library.sqlite");
app.setPath("appData", directory);
process.env.VIDEO_TAGGER_PROFILE = profile;
app.disableHardwareAcceleration();
const openedPaths = [];
const inventory = Promise.withResolvers();
let inventoryReads = 0;
let runtimeCalls = 0;
net.fetch = async () => { throw new Error("Fixture has no local Ollama"); };
shell.openPath = async directory => { openedPaths.push(directory); return ""; };

if (mode === "edit" || mode === "palette" || mode === "paused-model") {
  fs.mkdirSync(profile, { recursive: true });
  const name = "树林.webm";
  const video = path.join(directory, name);
  execFileSync(mediaTools(false).ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=96x64:rate=12",
    "-t", "1", "-c:v", "libvpx", video], { windowsHide: true });
  const { size, mtimeMs } = fs.statSync(video);
  const seed = new Library(database);
  seed.saveSetting("shiftDrop", false);
  seed.saveSetting("visionSource", "cloud");
  seed.saveSetting("ollamaRuntimeSource", "gh-proxy");
  if (mode === "palette") seed.saveSetting("tagPalette", "classic");
  if (mode === "paused-model") {
    seed.saveSetting("visionSource", "local");
    seed.saveSetting("localVisionModel", "qwen3-vl:2b-instruct");
    seed.saveSetting("localOllamaManaged", true);
    seed.saveSetting("taggingPaused", true);
  }
  seed.db.prepare(`INSERT INTO items (path, path_key, name, size, mtime, state, analysis, queued_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'done', ?, 0, 0)`).run(video, video.toLowerCase(), name, size, mtimeMs,
    JSON.stringify({ summary: "树林里的徒步者", tags: ["森林", "handheld camera tracking through trees"] }));
  seed.close();
}

if (mode === "paused-model") {
  require("../../src/ollama-windows").createOllamaRuntime = () => ({
    inspect: async () => null,
    prepare: async ({ managed, reuseInstalled, download }) => {
      runtimeCalls++;
      assert.deepEqual({ managed, reuseInstalled, download }, { managed: true, reuseInstalled: true, download: undefined });
      return { address: "http://127.0.0.1:25432", version: "fixture" };
    },
    stop: async () => {},
  });
  require("../../src/model").listLocalModels = async address => {
    assert.equal(address, "http://127.0.0.1:25432");
    inventoryReads++;
    return inventory.promise;
  };
}

require("../../src/main");

async function until(check, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await check();
    if (value) return value;
    await pause(25);
  }
  assert.fail(description);
}

async function verify() {
  const findWindow = filename => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes(filename));
  const win = await until(() => findWindow("library.html"), "Library window did not load");
  // A short reopen check can finish while the second renderer is still navigating.
  const boxWindow = await until(() => findWindow("drop.html"), "Drop window did not load");
  await until(() => !boxWindow.webContents.isLoading() && !win.webContents.isLoading(), "Renderers did not finish loading");
  const js = code => win.webContents.executeJavaScript(code, true);
  await until(() => js("document.getElementById('results-count')?.textContent"), "Library snapshot did not render");
  win.setSize(720, 480);
  win.focus();
  win.webContents.focus();

  if (mode === "paused-model") {
    assert.equal(runtimeCalls, 0, "Starting a paused queue should not start Ollama");
    const settings = () => js("tagger.settings().then(config => [config.taggingPaused, config.modelStatus.state, config.vision.model])");
    assert.deepEqual(await settings(), [true, "paused", "qwen3-vl:2b-instruct"]);
    await js("document.querySelector('#app-menu-trigger').click(); document.querySelector('#settings-trigger').click()");
    await until(() => inventoryReads === 1, "Settings did not check the managed model store");
    const action = () => js(`(() => {
      const button = document.getElementById('use-local-model');
      return [button.textContent.trim(), button.disabled];
    })()`);
    assert.deepEqual(await action(), ["正在检查本机 Ollama…", true]);
    inventory.resolve(["qwen3-vl:2b-instruct", "qwen3-vl:4b-instruct"]);
    await until(async () => (await action())[0] === "使用中", "The previously enabled model was not recognized");
    assert.deepEqual(await action(), ["使用中", true]);
    assert.equal(await js("Array.from(document.getElementById('local-model-select').options).filter(option => option.text.includes('已下载')).length"), 2);
    assert.deepEqual(await settings(), [true, "paused", "qwen3-vl:2b-instruct"]);
    assert.equal(runtimeCalls, 1);
    return;
  }

  if (mode === "palette") {
    return require("./tag-palette.cjs")({ js, until });
  }

  const logShortcut = `document.dispatchEvent(new KeyboardEvent('keydown', {
    ctrlKey: true, shiftKey: true, code: 'KeyL', key: 'L', cancelable: true
  }))`;
  assert.equal(await js(logShortcut), true, "The shortcut should be inactive with settings closed");
  await js("document.querySelector('#app-menu-trigger').click(); document.querySelector('#settings-trigger').click()");
  await until(() => js("document.getElementById('settings-dialog').open"), "Settings did not open");
  assert.deepEqual(await js(`Array.from(dialog.querySelector('.settings-body').children,
    section => section.getAttribute('aria-labelledby'))`), ["model-title", "language-title", "drawer-title capture-title"]);
  assert.deepEqual(await js(`Array.from(dialog.querySelectorAll('.settings-section'), section => {
    const style = getComputedStyle(section);
    return [style.paddingBlockStart, style.paddingBlockEnd];
  })`), [["16px", "22px"], ["22px", "22px"], ["22px", "16px"]], "Both separators should have 22px of padding on each side");
  assert.deepEqual(await js(`Array.from(document.querySelectorAll('.feedback-link > svg use'),
    icon => icon.getAttribute('href'))`), ["#i-external"]);
  assert.equal(await js("document.activeElement.id"), "model-source");
  assert.equal(await js("document.getElementById('settings-version').textContent"), `v${app.getVersion()}`);
  assert.deepEqual(await js(`['model-title', 'language-title'].map(id => {
    const svg = document.getElementById(id).querySelector('svg');
    const style = getComputedStyle(svg);
    return [svg.querySelector('use').getAttribute('href'), style.width, style.stroke, style.strokeWidth];
  })`), [["#i-brain", "18px", "rgb(180, 180, 180)", "1.8px"], ["#i-globe", "18px", "rgb(180, 180, 180)", "1.8px"]]);
  const assertPreferences = async (language, detail, label) => {
    assert.deepEqual(await js(`[
      document.documentElement.lang,
      document.getElementById('app-language').value,
      document.getElementById('tag-detail').valueAsNumber,
      document.getElementById('tag-detail').getAttribute('aria-valuetext'),
      detailSlider.style.getPropertyValue('--tag-detail-fill')
    ]`), [language, language, detail, label, ["0%", "50%", "100%"][detail - 1]]);
  };
  if (mode === "reopen") {
    await assertPreferences("en-US", 3, "Most detailed");
    return;
  }
  await assertPreferences("zh-CN", 2, "丰富");
  assert.deepEqual(await js("[detailSlider.min, detailSlider.max, detailSlider.step]"), ["1", "3", "1"]);
  assert.equal(await js("detailSlider.parentElement.innerText.trim()"), "标签详细度");
  assert.equal(await js(`(() => {
    const centerY = element => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    return Math.abs(centerY(detailSlider) - centerY(detailSlider.labels[0])) < 1;
  })()`), true, "The slider and its label should share a vertical center");
  assert.equal(await js("Boolean(dialog.querySelector('#tagging-hint, #open-local-logs'))"), false);

  for (const type of ["keyDown", "keyUp"]) {
    win.webContents.sendInputEvent({ type, keyCode: "L", modifiers: ["control", "shift"] });
  }
  await until(() => js("document.querySelector('#settings-message').textContent.includes('日志文件夹已打开')"),
    "The shortcut did not open diagnostics");
  assert.deepEqual(openedPaths, [path.join(profile, "logs")]);

  const settingsBounds = () => js("dialog.getBoundingClientRect().toJSON()");
  for (const [width, height] of [[1120, 720], [720, 480]]) {
    win.setSize(width, height);
    await until(() => js(`innerWidth >= ${width - 24} && innerWidth <= ${width}`), "Window did not resize");
    const initialBounds = await settingsBounds();
    for (const source of ["local", "cloud"]) {
      await js(`byId('model-source').value = '${source}'; byId('model-source').dispatchEvent(new Event('change'));`);
      assert.deepEqual(await settingsBounds(), initialBounds, "Switching models resized or moved the settings dialog");
    }
  }

  const assertLocalPicker = async caption => {
    const picker = await js(`(() => {
      const source = document.getElementById('model-source');
      source.value = 'local';
      source.dispatchEvent(new Event('change'));
      const select = document.getElementById('local-model-select');
      return {
        label: select.labels[0].textContent.trim(),
        options: Array.from(select.options, option => option.textContent),
        value: select.value, hasSourcePicker: !!document.getElementById('local-runtime-source')
      };
    })()`);
    assert.ok(picker.label.startsWith(caption), picker.label);
    assert.equal(picker.hasSourcePicker, false);
    assert.equal(picker.options.length, 2);
    assert.match(picker.options[0], /^Small\b.*1\.9 GB/);
    assert.match(picker.options[1], /^Big\b.*3\.3 GB/);
    assert.doesNotMatch(picker.options.join(" "), /qwen/i);
    assert.equal(picker.value, "qwen3-vl:2b-instruct");
  };
  await assertLocalPicker("选择模型");

  const setLanguage = async (value, expected = value) => {
    await js(`languageSelect.value = ${JSON.stringify(value)}; languageSelect.dispatchEvent(new Event('change'));`);
    await until(() => js(`!savingTagging && document.documentElement.lang === ${JSON.stringify(expected)}`), "Language did not update");
  };
  await js(`
    document.getElementById('model-source').value = 'cloud';
    document.getElementById('model-source').dispatchEvent(new Event('change'));
    document.getElementById('cloud-provider').value = 'compatible';
    document.getElementById('cloud-provider').dispatchEvent(new Event('change'));
    document.getElementById('model-address').value = 'https://model.example.invalid/v1';
    document.getElementById('model-key').value = 'unsaved-test-value';
  `);
  await setLanguage("en-US");
  await assertPreferences("en-US", 2, "Expanded");
  assert.deepEqual(await js(`[
    document.getElementById('settings-title').textContent, document.getElementById('model-address').value,
    document.getElementById('model-key').value, document.getElementById('view-label').textContent,
    document.getElementById('cloud-provider').selectedOptions[0].textContent
  ]`), ["Settings", "https://model.example.invalid/v1", "unsaved-test-value", "Videos", "OpenAI compatible (custom)"]);
  assert.equal(await js(`(() => {
    const body = document.querySelector('.settings-body');
    const detail = document.querySelector('#tag-detail');
    detail.scrollIntoView({ block: 'nearest' });
    const control = detail.getBoundingClientRect();
    const dialog = document.querySelector('#settings-dialog').getBoundingClientRect();
    return body.scrollWidth <= body.clientWidth && control.left >= dialog.left && control.right <= dialog.right &&
      control.top >= dialog.top && control.bottom <= dialog.bottom;
  })()`), true, "English controls must fit within the minimum-size settings window");
  assert.equal(await js(`(() => {
    const body = dialog.querySelector('.settings-body');
    const version = document.getElementById('settings-version');
    const footer = version.parentElement;
    const initial = version.getBoundingClientRect();
    const previousScroll = body.scrollTop;
    body.scrollTop = body.scrollHeight;
    const scrolled = version.getBoundingClientRect();
    body.scrollTop = previousScroll;
    const bounds = footer.getBoundingClientRect();
    return initial.top === scrolled.top && initial.right === scrolled.right &&
      scrolled.right > bounds.left + bounds.width / 2 && scrolled.bottom <= bounds.bottom;
  })()`), true, "The version should stay visible at the bottom right while settings scroll");

  await js("document.getElementById('tag-detail').focus()");
  for (const type of ["keyDown", "keyUp"]) win.webContents.sendInputEvent({ type, keyCode: "Home" });
  await until(() => js("!savingTagging && detailSlider.valueAsNumber === 1"), "Slider did not respond to Home");
  await assertPreferences("en-US", 1, "Brief");
  for (const type of ["keyDown", "keyUp"]) win.webContents.sendInputEvent({ type, keyCode: "Right" });
  await until(() => js("!savingTagging && detailSlider.valueAsNumber === 2"), "Slider did not respond to the right arrow");
  await assertPreferences("en-US", 2, "Expanded");
  for (const type of ["keyDown", "keyUp"]) win.webContents.sendInputEvent({ type, keyCode: "End" });
  await until(() => js("!savingTagging && detailSlider.valueAsNumber === 3"), "Slider did not respond to End");
  await assertPreferences("en-US", 3, "Most detailed");

  const fixture = new Library(database);
  try {
    fixture.db.exec(`CREATE TRIGGER deny_tagging_write BEFORE UPDATE OF value ON settings WHEN NEW.key = '${tagging.key}'
      BEGIN SELECT RAISE(ABORT, 'Fixture write denied'); END`);
    await setLanguage("zh-CN", "en-US");
    await assertPreferences("en-US", 3, "Most detailed");
    assert.match(await js("document.getElementById('tagging-message').textContent"), /Could not save.*Fixture write denied/);
  } finally {
    fixture.db.exec("DROP TRIGGER IF EXISTS deny_tagging_write");
    fixture.close();
  }

  await setLanguage("zh-CN");
  await assertPreferences("zh-CN", 3, "最详细");
  await setLanguage("en-US");
  const box = await until(() => findWindow("drop.html"), "Drop window did not load");
  assert.equal(await box.webContents.executeJavaScript("document.querySelector('main').getAttribute('aria-label')"), "Video drop box");
  await assertLocalPicker("Select model");
  const unsupported = await js("tagger.downloadLocalModel('qwen2.5vl:3b').then(() => '', err => err.message)");
  assert.match(unsupported, /choose.*local model/i);

  const item = await js(`tagger.snapshot({ tag: 'handheld camera tracking through trees' }).then(view => view.items[0])`);
  assert.equal(item.analysis.summary, "树林里的徒步者");
  await js("document.getElementById('close-settings').click(); tagger.openPreview(" + item.id + ")");
  const player = await until(() => findWindow("player.html"), "Player window did not load");
  assert.equal(await player.webContents.executeJavaScript("document.querySelector('#close-player').getAttribute('aria-label')"), "Close player");
  await js("tagger.closePreview()");
}

app.whenReady().then(verify).then(() => {
  console.log("TAGGING_SETTINGS_PASS");
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
