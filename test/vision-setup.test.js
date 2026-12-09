"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Library } = require("../src/library");
const { createModelSettings, downloadLocalModel, localModel, localModels } = require("../src/model");
const { Queue } = require("../src/queue");
const { visionStatus } = require("../src/vision-status");

test("a fresh profile defaults to local vision without treating the selection as an enabled model", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  let runtimeChecks = 0;
  const model = createModelSettings(library, {}, async () => {
    runtimeChecks++;
    return "http://127.0.0.1:11434";
  });
  assert.deepEqual(localModels.map(({ id, label }) => [id, label]), [
    ["qwen3-vl:2b-instruct", "Small"], ["qwen3-vl:4b-instruct", "Big"],
  ]);
  assert.equal(localModel, "qwen3-vl:2b-instruct");
  assert.equal(model.source(), "local");
  assert.equal(model.selectedLocal(), localModel);
  assert.equal(model.publicSettings(), null);
  assert.equal(await model.load(), null);
  assert.equal(runtimeChecks, 0, "Startup must not prepare or download a runtime before the user enables a model.");

  t.mock.method(globalThis, "fetch", async () => Response.json({ models: [{ name: localModel }] }));
  await model.save({ source: "local", model: localModel });
  assert.equal(model.publicSettings().model, localModel);
  const reopened = createModelSettings(library, {});
  assert.equal(reopened.source(), "local");
  assert.equal((await reopened.load()).model, localModel);
});

test("legacy cloud and local profiles keep their selected source and credentials", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  const cloud = { address: "https://example.invalid/v1", endpoint: "https://example.invalid/v1/chat/completions",
    model: "existing-vision", encrypted: Buffer.from("existing-key").toString("base64") };
  library.saveSetting("vision", cloud);
  const model = createModelSettings(library, { decryptStringAsync: async bytes => ({ result: bytes.toString() }) });
  assert.equal(model.source(), "cloud");
  assert.equal((await model.load()).key, "existing-key");
  library.saveSetting("visionSource", "local");
  assert.equal(model.source(), "local");
  assert.equal(model.publicSettings().model, "qwen2.5vl:3b");
  t.mock.method(globalThis, "fetch", async () => Response.json({ models: [{ name: "qwen2.5vl:3b" }] }));
  assert.equal((await model.load()).model, "qwen2.5vl:3b");
  assert.equal(model.cloudSettings().hasKey, true);
});

test("a saved 3B model works until the user explicitly enables a catalog model", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  const legacy = "qwen2.5vl:3b";
  const big = "qwen3-vl:4b-instruct";
  library.saveSetting("visionSource", "local");
  library.saveSetting("localVisionModel", legacy);
  const settings = createModelSettings(library, {});
  const installed = new Set([legacy, big]);
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(new URL(url).pathname);
    return Response.json({ models: [...installed].map(name => ({ name })) });
  });
  assert.equal((await settings.load()).model, legacy);
  installed.delete(legacy);
  await assert.rejects(settings.load(), { code: "OLLAMA_MODEL_MISSING" });
  assert.equal(settings.selectedLocal(), legacy);

  const oldSelection = { source: "local", model: legacy };
  await assert.rejects(downloadLocalModel(legacy), { code: "BAD_MODEL" });
  await assert.rejects(settings.test(oldSelection), { code: "BAD_MODEL" });
  await assert.rejects(settings.save(oldSelection), { code: "BAD_MODEL" });
  assert.deepEqual(calls, ["/api/tags", "/api/tags"]);

  await settings.save({ source: "local", model: big });
  const reopened = createModelSettings(library, {});
  assert.equal(reopened.selectedLocal(), big);
  assert.equal((await reopened.load()).model, big);
});

test("blocked queue items stay queued and resume after a model is enabled or restored", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  const add = library.db.prepare(`INSERT INTO items
    (path, path_key, name, size, mtime, state, queued_at, updated_at)
    VALUES (?, ?, ?, 1, 0, 'queued', 0, 0)`);
  add.run("first.mp4", "first.mp4", "first.mp4");
  let config = null;
  let missing = false;
  const errors = [];
  const queue = new Queue({ library, model: { async load() {
    if (missing) throw new Error("请先下载本地视觉模型。");
    return config;
  } }, onChange() {}, onConfigError: message => errors.push(message) });
  t.after(() => queue.stop());
  queue.run = async item => {
    library.extracted(item.id, 1, null);
    library.complete(item.id, { tags: ["测试"], summary: "测试视频" });
  };
  const status = downloading => visionStatus({
    configured: !!config, ready: queue.modelReady, error: queue.configError, downloading,
  });

  queue.kick();
  await queue.loop;
  assert.equal(library.list().counts.queued, 1);
  assert.equal(status(false).state, "unconfigured");
  assert.equal(status(true).state, "downloading");
  assert.match(status(true).message, /自动开始/);

  config = { model: localModel };
  queue.kick();
  await queue.loop;
  assert.equal(library.list().counts.done, 1);
  assert.equal(status(false).state, "ready");
  assert.equal(status(true).state, "ready", "Downloading an alternative must not block the working model.");

  add.run("second.mp4", "second.mp4", "second.mp4");
  missing = true;
  queue.kick();
  await queue.loop;
  assert.equal(library.list().counts.queued, 1);
  assert.equal(status(false).state, "unavailable");
  assert.match(status(false).message, /请先下载本地视觉模型/);
  assert.equal(status(true).state, "downloading");
  assert.deepEqual(errors, ["请先下载本地视觉模型。"]);

  missing = false;
  queue.kick();
  await queue.loop;
  assert.equal(library.list().counts.done, 2);
  assert.equal(queue.configError, "");
  assert.equal(status(false).state, "ready");
});
