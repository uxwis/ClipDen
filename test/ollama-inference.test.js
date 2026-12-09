"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { analyze } = require("../src/model");

const config = { endpoint: "http://127.0.0.1:11434/api/chat", model: "qwen3-vl:2b-instruct", local: true };
const frames = Array.from({ length: 6 }, (_, index) => Buffer.from("frame-" + index));
const compact = frames.map(frame => Buffer.from("compact-" + frame));
const imageList = images => images.map(frame => frame.toString("base64"));
const success = (summary = "视频全部画面") => Response.json({ message: {
  content: JSON.stringify({ summary, tags: ["测试"] }),
} });
const failure = (error, status = 500) => Response.json({ error }, { status });

test("a local 500 retries smaller images and batches while retaining all sampled moments", async t => {
  const bodies = [];
  let prepared = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return bodies.length === 1 ? failure("CUDA out of memory") : success();
  });
  const result = await analyze(config, frames, "输出.mp4", {
    prepareCompactFrames: async () => { prepared++; return compact; },
  });
  assert.equal(result.summary, "视频全部画面");
  assert.equal(prepared, 1);
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0].messages[0].images, imageList(frames));
  assert.deepEqual(bodies[1].messages[0].images, imageList(compact));
  assert.deepEqual(bodies[1].options, { num_ctx: 4096, num_batch: 64, num_predict: 768 });
  assert.equal(bodies[1].truncate, false);
});

test("context expansion that exhausts memory falls back to compact frames", async t => {
  const contexts = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    contexts.push(body.options.num_ctx);
    if (contexts.length === 1) return failure("context length exceeded", 400);
    if (contexts.length === 2) return failure("unable to allocate memory");
    return success();
  });
  await analyze(config, frames, "fixture.mp4", { prepareCompactFrames: async () => compact });
  assert.deepEqual(contexts, [8192, 12288, 4096]);
});

test("persistent multi-image failures analyze every frame in order and synthesize validated observations", async t => {
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    if (body.messages[0].images.length > 1) return failure("the model failed to generate a response");
    return success(body.messages[0].images.length ? "观察 " + (bodies.length - 2) : "完整视频摘要");
  });
  const result = await analyze(config, frames, "总合成.mp4", { prepareCompactFrames: async () => compact });
  assert.equal(result.summary, "完整视频摘要");
  assert.equal(bodies.length, 9);
  assert.deepEqual(bodies.slice(2, 8).flatMap(body => body.messages[0].images), imageList(compact));
  const merge = bodies.at(-1).messages[0];
  assert.deepEqual(merge.images, []);
  for (let index = 1; index <= 6; index++) assert.ok(merge.content.includes("观察 " + index));
});

test("English and high detail reach every local recovery request", async t => {
  const bodies = [];
  const samples = [...frames, Buffer.from("frame-6"), Buffer.from("frame-7")];
  const compactSamples = samples.map(frame => Buffer.from("compact-" + frame));
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    const { images, content } = body.messages[0];
    bodies.push(body);
    assert.match(content, /in English/);
    assert.match(content, images.length === 1 ? /13 to 19 distinct labels/ : /20 to 26 distinct labels/);
    assert.match(content, /lighting, composition, camera movement/);
    if (images.length > 1) return failure("the model failed to generate a response");
    if (images.length) assert.match(content, new RegExp("sample " + (bodies.length - 2) + " of 8"));
    else assert.match(content, /Synthesize the following observations.*Hiker on a trail/);
    const tags = images.length ? ["hiker", "forest trail"]
      : Array.from({ length: 30 }, (_, index) => "Trail landmark " + (index + 1));
    return Response.json({ message: { content: JSON.stringify({ summary: "Hiker on a trail", tags }) } });
  });
  const result = await analyze(config, samples, "树林.mp4", {
    prepareCompactFrames: async () => compactSamples, taggingPreferences: { language: "en-US", detail: 3 },
  });
  assert.equal(result.tags.length, 26);
  assert.equal(bodies.length, 11);
  assert.deepEqual(bodies.slice(2, -1).flatMap(body => body.messages[0].images), imageList(compactSamples));
  assert.deepEqual(bodies.at(-1).options, { num_ctx: 8192, num_batch: 64, num_predict: 1536 });
});

test("GPU runner failures try CPU once and retain that backend for the remaining frames", async t => {
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    return body.options.num_gpu === 0 ? success() : failure("llama runner process has terminated: CUDA error");
  });
  await analyze(config, frames, "fixture.mp4", { prepareCompactFrames: async () => compact });
  assert.equal(bodies.length, 10);
  assert.equal(bodies.slice(0, 3).every(body => body.options.num_gpu === undefined), true);
  assert.equal(bodies.slice(3).every(body => body.options.num_gpu === 0), true);
});

test("a persistent resource failure has bounded retries and an actionable sanitized cause", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return failure("model requires more system memory (6 GiB) than is available (2 GiB)\nhttps://host.invalid/file?signature=private");
  });
  await assert.rejects(analyze(config, frames, "fixture.mp4"), error => {
    assert.equal(error.code, "OLLAMA_MEMORY");
    assert.equal(error.status, 500);
    assert.match(error.message, /6 GiB/);
    assert.match(error.message, /Small/);
    assert.ok(!error.message.includes("signature"));
    return true;
  });
  assert.equal(calls, 4);
});

test("configuration and image errors retain their cause without load retries", async t => {
  const cases = [
    ["model does not support images", "OLLAMA_COMPATIBILITY", 500],
    ["unsupported model architecture: newer-vision", "OLLAMA_COMPATIBILITY", 500],
    ["failed to decode image", "OLLAMA_IMAGE", 500],
    ["unexpected internal state", "MODEL_HTTP", 400],
    ["unauthorized", "AUTH", 401],
    ["model not found", "NOT_FOUND", 404],
    ["busy", "BUSY", 429],
  ];
  let calls = 0;
  let current;
  t.mock.method(globalThis, "fetch", async () => { calls++; return failure(current[0], current[2]); });
  for (current of cases) {
    const before = calls;
    await assert.rejects(analyze(config, frames, "fixture.mp4"), { code: current[1] });
    assert.equal(calls, before + 1);
  }
});

test("cloud 500 errors and invalid answers never trigger local recovery", async t => {
  let calls = 0;
  const mock = t.mock.method(globalThis, "fetch", async () => { calls++; return failure("internal error"); });
  await assert.rejects(analyze({ ...config, local: false }, frames, "fixture.mp4"), { code: "MODEL_HTTP" });
  assert.equal(calls, 1);
  mock.mock.mockImplementation(async () => { calls++; return Response.json({ message: { content: "invalid" } }); });
  await assert.rejects(analyze(config, frames, "fixture.mp4"), { code: "AI_RESULT_INVALID" });
  assert.equal(calls, 2);
});

test("cancellation during compaction prevents all later inference requests", async t => {
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return failure("CUDA out of memory"); });
  await assert.rejects(analyze(config, frames, "fixture.mp4", {
    signal: controller.signal,
    prepareCompactFrames: async () => { controller.abort(); return compact; },
  }), { name: "AbortError" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
});

test("one deadline covers the whole recovery and stops a stalled request", async t => {
  let calls = 0;
  let aborted = false;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    calls++;
    if (calls === 1) return failure("CUDA out of memory");
    return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => {
      aborted = true;
      reject(new Error("aborted"));
    }, { once: true }));
  });
  await assert.rejects(analyze(config, frames, "fixture.mp4", { timeoutMs: 50 }), { name: "TimeoutError" });
  assert.equal(calls, 2);
  assert.equal(aborted, true);
});

test("recovery refuses incomplete sampling and never saves a partial-frame analysis", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return failure("CUDA out of memory"); });
  await assert.rejects(analyze(config, frames, "fixture.mp4", { prepareCompactFrames: async () => compact.slice(1) }),
    { code: "MEDIA_INVALID" });
  assert.equal(calls, 1);
});
