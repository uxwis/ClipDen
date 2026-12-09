"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chooseFrameTimes } = require("../src/analysis");
const { analyze } = require("../src/model");
const { Library } = require("../src/library");
const { mediaTools } = require("../src/media");
const { Queue } = require("../src/queue");
const tagging = require("../ui/tagging-preferences");

const cloud = { endpoint: "https://model.example.invalid/v1/chat/completions", model: "vision-test" };
const frames = [Buffer.from("frame")];
const englishTag = "handheld camera tracking through trees";
const invalidLength = "a".repeat(41);
const replies = {
  "en-US": { summary: "A handheld camera follows a hiker through the woods.", tags: [englishTag, "Forest", "forest", invalidLength],
    scenes: ["FOREST", "scene label 1", ...Array.from({ length: 28 }, (_, index) => "Trail landmark " + (index + 1))] },
  "zh-CN": { summary: "手持镜头跟随徒步者穿过树林。", tags: ["徒步", "森林", "字".repeat(21)],
    scenes: ["森林", "场景1", ...Array.from({ length: 28 }, (_, index) => "山径地标" + (index + 1))] },
};
const cloudResponse = output => Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });

test("each detail level steers the cloud prompt and caps merged labels in both languages", async t => {
  let expected;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const prompt = JSON.parse(options.body).messages[0].content[0].text;
    assert.match(prompt, expected.language === "en-US" ? /in English/ : /简体中文/);
    assert.ok(prompt.includes(expected.language === "en-US" ? expected.min + " to " + expected.max : expected.min + " 到 " + expected.max));
    if (expected.detail === tagging.brief) assert.match(prompt, /main subjects, actions|主要主体、动作/);
    if (expected.detail === tagging.mostDetailed) assert.match(prompt, /lighting, composition, camera movement|光线、构图、镜头/);
    assert.match(prompt, /树林\.mp4/);
    return cloudResponse(replies[expected.language]);
  });

  for (const language of ["en-US", "zh-CN"]) {
    for (const [detail, count, min, max] of [[1, 1, 5, 8], [2, 1, 12, 18], [3, 1, 13, 19], [3, 12, 24, 30]]) {
      expected = { language, detail, min, max };
      const samples = Array.from({ length: count }, (_, index) => Buffer.from("frame-" + index));
      const result = await analyze(cloud, samples, "树林.mp4", { taggingPreferences: expected });
      assert.equal(result.summary, replies[language].summary);
      assert.equal(result.tags.length, max);
      assert.equal(new Set(result.tags.map(tag => tag.toLowerCase())).size, result.tags.length);
      assert.ok(result.tags.every(tag => tag.length <= (language === "en-US" ? 40 : 20)));
      assert.ok(result.tags.every(tag => !["scene label 1", "场景1"].includes(tag)));
      if (language === "en-US") assert.equal(result.tags[0], englishTag);
    }
  }
});

test("the most detailed tier spreads additional samples across long videos up to the frame limit", () => {
  assert.deepEqual(chooseFrameTimes(0, tagging.mostDetailed), [0]);
  assert.deepEqual(chooseFrameTimes(2, tagging.mostDetailed), [1]);
  assert.equal(chooseFrameTimes(600, tagging.rich).length, 6);
  assert.deepEqual(chooseFrameTimes(60, tagging.mostDetailed), [3.75, 11.25, 18.75, 26.25, 33.75, 41.25, 48.75, 56.25]);
  assert.equal(chooseFrameTimes(180, tagging.mostDetailed).length, 12);
  assert.equal(chooseFrameTimes(600, tagging.mostDetailed).length, 12);
});

test("uncertain videos may return one tag and obvious language mismatches fail validation", async t => {
  let reply = { summary: "A tree stands alone.", tags: ["tree"] };
  t.mock.method(globalThis, "fetch", async () => cloudResponse(reply));
  const english = { taggingPreferences: { language: "en-US", detail: tagging.mostDetailed } };
  const result = await analyze(cloud, frames, "scene.mp4", english);
  assert.deepEqual(result.tags, ["tree"]);
  await assert.rejects(analyze(cloud, frames, "scene.mp4"), { code: "AI_RESULT_LANGUAGE" });
  reply = { ...reply, scenes: ["树林"] };
  await assert.rejects(analyze(cloud, frames, "scene.mp4", english), { code: "AI_RESULT_LANGUAGE" });
  reply = { summary: "树林里有一棵树。", tags: ["树", "HDR"] };
  assert.deepEqual((await analyze(cloud, frames, "scene.mp4")).tags, ["树", "HDR"]);
});

test("English phrases remain searchable and filterable in the existing tag directory", t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  assert.deepEqual(library.taggingPreferences(), { language: "zh-CN", detail: tagging.rich });
  for (const value of [null, { language: "en", detail: 3 }, { language: "zh-CN", detail: "2" }, { language: "en-US", detail: 4 }]) {
    assert.equal(tagging.valid(value), false);
  }
  for (const [legacy, detail] of [[1, 1], [2, 1], [3, 2], [4, 2], [5, 3]]) {
    library.saveSetting(tagging.legacyKey, { language: "en-US", detail: legacy });
    assert.deepEqual(library.taggingPreferences(), { language: "en-US", detail });
  }
  library.saveSetting(tagging.key, { language: "zh-CN", detail: tagging.brief });
  assert.deepEqual(library.taggingPreferences(), { language: "zh-CN", detail: tagging.brief });
  const item = library.db.prepare(`INSERT INTO items (path, path_key, name, size, mtime, state, queued_at, updated_at)
    VALUES (?, ?, ?, 1, 0, 'analyzing', 0, 0) RETURNING id`).get("forest.mp4", "forest.mp4", "forest.mp4");
  library.complete(item.id, { summary: replies["en-US"].summary, tags: [englishTag] });
  assert.deepEqual(library.tagDirectory().tags.map(row => ({ ...row })), [{ tag: englishTag, n: 1 }]);
  assert.equal(library.list({ query: "CAMERA TRACKING" }).items[0].id, item.id);
  assert.equal(library.list({ tag: englishTag }).items[0].id, item.id);
});

test("the queue snapshots preferences when work starts and leaves completed analyses intact", { timeout: 15_000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-tagging-"));
  const file = path.join(directory, "library.sqlite");
  const library = new Library(file);
  const tools = mediaTools(false);
  const first = path.join(directory, "first.mp4");
  const second = path.join(directory, "second.mp4");
  const third = path.join(directory, "third.mp4");
  const queue = new Queue({ library, tools, temporary: path.join(directory, "frames"), model: { load: async () => cloud },
    onChange() {}, onConfigError: message => assert.fail(message) });
  t.after(async () => {
    await queue.stop();
    library.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  execFileSync(tools.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=1", "-t", "60", "-c:v", "mpeg4", first]);
  execFileSync(tools.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=black:size=160x90:rate=1", "-t", "60", "-c:v", "mpeg4", third]);
  await fs.copyFile(first, second);
  await library.enqueue([first, second, third]);

  const initial = { language: "zh-CN", detail: tagging.brief };
  const updated = { language: "en-US", detail: tagging.mostDetailed };
  const latest = { language: "en-US", detail: tagging.rich };
  library.saveSetting(tagging.key, initial);
  const requests = [];
  let changedDuringExtraction = false;
  queue.onChange = () => {
    const item = queue.active && library.get(queue.active.id);
    if (!changedDuringExtraction && item?.name === "first.mp4" && item.state === "extracting") {
      changedDuringExtraction = true;
      library.saveSetting(tagging.key, updated);
    }
  };
  let firstAttempt = true;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const [instruction, ...images] = JSON.parse(options.body).messages[0].content;
    const prompt = instruction.text;
    requests.push({ prompt, frames: images.length });
    if (prompt.includes("third.mp4") && firstAttempt) {
      firstAttempt = false;
      return cloudResponse(replies["zh-CN"]);
    }
    return cloudResponse(prompt.includes("in English") ? replies["en-US"] : replies["zh-CN"]);
  });
  queue.kick();
  await queue.loop;

  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(request => request.frames), [6, 8, 1]);
  assert.match(requests[0].prompt, /简体中文.*5 到 8/);
  assert.match(requests[1].prompt, /20 to 26 distinct labels/);
  assert.match(requests[2].prompt, /13 to 19 distinct labels/);
  const byName = name => library.list().items.find(item => item.name === name);
  const saved = byName("first.mp4").analysis;
  assert.equal(saved.tags.length, 8);
  assert.equal(byName("second.mp4").analysis.tags.length, 26);
  assert.equal(byName("third.mp4").state, "failed");

  library.saveSetting(tagging.key, latest);
  assert.ok(await library.retry(byName("third.mp4").id));
  queue.kick();
  await queue.loop;
  assert.match(requests[3].prompt, /12 to 18 distinct labels/);
  assert.equal(byName("third.mp4").analysis.tags.length, 18);
  assert.deepEqual(byName("first.mp4").analysis, saved);
  assert.equal(byName("second.mp4").analysis.tags.length, 26);
  const reopened = new Library(file);
  try { assert.deepEqual(reopened.taggingPreferences(), latest); }
  finally { reopened.close(); }
});
