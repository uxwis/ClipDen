"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { createServer, request } = require("node:http");
const { createServer: createTcpServer, connect } = require("node:net");
const { once } = require("node:events");
const { execFileSync } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");
const { runInNewContext } = require("node:vm");
const { setTimeout: pause } = require("node:timers/promises");
const { Library } = require("../src/library");
const { Queue } = require("../src/queue");
const { Covers } = require("../src/covers");
const { analyze, createModelSettings, downloadLocalModel, localModel, localModels, cloudProviders } = require("../src/model");
const { createOllamaRuntime, ollamaAddress, runtimeVersion } = require("../src/ollama-windows");
const { modelCdn, probeModelNetwork, startModelProxy, systemProxyUrl } = require("../src/ollama-network");
const { mediaTools } = require("../src/media");
const { createPlayback } = require("../src/playback");

async function until(check) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await pause(25);
  }
  assert.fail("The expected queue state did not arrive.");
}

test("the wide tag mosaic joins adjacent regions into one layout", async () => {
  const source = await fs.readFile(path.join(__dirname, "../ui/tag-mosaic.js"), "utf8");
  const layoutTagMosaic = runInNewContext(source + "\nlayoutTagMosaic;");
  const tags = Array.from({ length: 115 }, (_, index) => ({
    tag: "示例标签 " + index, n: Math.max(1, 8 - index),
  }));
  const { tiles, contourWidth } = layoutTagMosaic(1680, tags);
  assert.equal(tiles.length, tags.length);
  assert.ok(tiles.filter(tile => tile.left < contourWidth - 12 &&
    tile.left + tile.width > contourWidth + 12).length >= 5);
  assert.ok(tiles.filter(tile => tile.top < 440 && tile.top + tile.height > 480).length >= 4);
});

test("tag directory includes the long tail and counts videos once", () => {
  const library = new Library(":memory:");
  try {
    assert.deepEqual(library.tagDirectory(), { counts: { total: 0 }, tags: [], taggedVideoCount: 0 });
    const insert = library.db.prepare(`INSERT INTO items
      (path, path_key, name, size, mtime, state, analysis, queued_at, updated_at)
      VALUES (?, ?, ?, 1, 0, ?, ?, 0, 0)`);
    const add = (name, tags) => insert.run(name, name, name, tags ? "done" : "queued",
      tags ? JSON.stringify({ tags }) : null).lastInsertRowid;
    const tail = Array.from({ length: 105 }, (_, index) => "标签" + String(index).padStart(3, "0"));
    add("first.mp4", ["共同标签", "共同标签", ...tail]);
    const second = add("second.mp4", ["共同标签", "另一个标签"]);
    add("queued.mp4", null);

    const directory = library.tagDirectory();
    assert.equal(directory.taggedVideoCount, 2);
    assert.equal(directory.counts.total, 3);
    assert.equal(directory.tags.length, 107);
    assert.equal(directory.tags[0].tag, "共同标签");
    assert.equal(directory.tags[0].n, 2);
    assert.deepEqual(directory.tags.filter(({ tag }) => tail.includes(tag)).map(({ tag }) => tag), tail);
    assert.equal(library.list({ tag: tail.at(-1) }).total, 1);
    assert.equal(library.list({ tag: tail.at(-1).slice(0, -1) }).total, 0);
    assert.equal(library.list({ queue: true }).total, 1);

    assert.ok(library.remove(second));
    assert.equal(library.tagDirectory().taggedVideoCount, 1);
    assert.equal(library.tagDirectory().tags.length, 106);
  } finally {
    library.close();
  }
});

test("a video refresh returns the loaded batches in the same order as scrolling", () => {
  const library = new Library(":memory:");
  try {
    const insert = library.db.prepare(`INSERT INTO items
      (path, path_key, name, size, mtime, state, queued_at, updated_at)
      VALUES (?, ?, ?, 1, 0, 'done', 0, 0)`);
    for (let i = 0; i < 113; i++) {
      const name = (i < 100 ? "match-" : "other-") + i + ".mp4";
      insert.run(name, name, name);
    }
    const first = library.list({ query: "match-" });
    const second = library.list({ query: "match-", page: 1 });
    const refreshed = library.list({ query: "match-", batches: 2 });
    assert.equal(refreshed.total, 100);
    assert.equal(refreshed.pages, 3);
    assert.equal(second.offset, first.items.length);
    assert.deepEqual(refreshed.items, [...first.items, ...second.items]);
    assert.equal(library.list({ query: "match-", batches: 3 }).items.length, 100);
  } finally {
    library.close();
  }
});

test("pending tasks exclude finished states and follow processing order across pages", () => {
  const library = new Library(":memory:");
  try {
    const insert = library.db.prepare(`INSERT INTO items
      (path, path_key, name, size, mtime, state, queued_at, updated_at)
      VALUES (?, ?, ?, 1, 0, ?, ?, 0)`);
    const add = (name, state, time) => insert.run(name, name, name, state, time);
    for (const state of ["done", "failed", "canceled", "interrupted"]) add(state, state, 0);
    assert.equal(library.list({ pending: true }).total, 0);
    for (let time = 6; time >= 0; time--) add("queued " + time, "queued", time);
    add("active", "analyzing", 7);

    const first = library.list({ pending: true });
    assert.equal(first.total, 8);
    assert.equal(first.pages, 2);
    assert.deepEqual(first.items.map(item => item.name), [
      "active", "queued 0", "queued 1", "queued 2", "queued 3", "queued 4",
    ]);
    assert.deepEqual(library.list({ pending: true, page: 1 }).items.map(item => item.name), ["queued 5", "queued 6"]);

    library.db.exec("UPDATE items SET state = 'done' WHERE state IN ('analyzing', 'queued')");
    const empty = library.list({ pending: true, page: 1 });
    assert.equal(empty.page, 0);
    assert.deepEqual(empty.items, []);
  } finally {
    library.close();
  }
});

test("real local video, durable queue, model failure and retry, search and relink", async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "video-tagger-test-"));
  const dbPath = path.join(temporary, "library.sqlite");
  let library = new Library(dbPath);
  const tools = mediaTools(false);
  const playback = createPlayback(tools);
  const covers = new Covers(library, tools, path.join(temporary, "frames"), () => {});
  const requests = [];
  let config = null;
  let invalid = true;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    requests.push({ endpoint: req.url, data });
    const text = data.messages[0].content[0].text || "";
    if (text.includes("取消演示") || text.includes("超时演示")) return;
    const content = text.includes("失败演示") && invalid ? "invalid"
      : JSON.stringify({ summary: "蓝色测试画面", tags: ["蓝色", "示例"] });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  const queue = new Queue({
    library, tools, temporary: path.join(temporary, "frames"),
    model: { load: async () => config }, onChange() {}, onConfigError: message => assert.fail(message),
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const source = path.join(temporary, "蓝色视频.mp4");
    const failure = path.join(temporary, "失败演示.mov");
    const cancel = path.join(temporary, "取消演示.mp4");
    const missing = path.join(temporary, "找不到.mp4");
    const document = path.join(temporary, "说明.txt");
    execFileSync(tools.ffmpeg, [
      "-v", "error", "-f", "lavfi", "-i", "color=blue:size=320x180:rate=15",
      "-t", "4", "-c:v", "mpeg4", source,
    ]);
    await fs.copyFile(source, failure);
    await fs.copyFile(source, cancel);
    const bytes = await fs.readFile(source);
    const before = await fs.stat(source);
    assert.deepEqual(await library.enqueue([failure, source, source, document, missing]), {
      added: 2, duplicate: 1, unsupported: 1, unavailable: 1, busy: 0,
    });
    queue.kick();
    covers.kick();
    await Promise.all([queue.loop, covers.loop]);
    assert.equal(library.list().counts.queued, 2);
    assert.equal(requests.length, 0);
    assert.ok(library.list().items.every(item => item.cover));
    const original = await playback.serve(new Request("tagger://video/1", { headers: { Range: "bytes=4-11" } }),
      { path: source }, "video");
    assert.equal(original.status, 206);
    assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes.subarray(4, 12));
    const compatible = await playback.serve(new Request("tagger://compatible/1"), { path: source }, "compatible");
    assert.equal(compatible.headers.get("content-type"), "video/webm");
    const stream = Buffer.from(await compatible.arrayBuffer());
    assert.ok(stream.length > 1000, "The fallback returned a video stream.");
    assert.equal(stream.readUInt32BE(0), 0x1a45dfa3); // EBML header
    config = { endpoint: "http://127.0.0.1:" + server.address().port + "/v1/chat/completions", model: "test", key: "" };
    queue.kick();
    await queue.loop;

    const completed = library.list();
    assert.equal(completed.counts.failed, 1, JSON.stringify(completed.items.map(item => [item.name, item.state, item.error])));
    const item = library.list({ tag: "蓝色", query: "测试画面" }).items[0];
    assert.equal(item.name, "蓝色视频.mp4");
    assert.equal(item.state, "done");
    assert.ok(library.thumb(item.id).byteLength > 100);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].endpoint, "/v1/chat/completions");
    const images = requests[1].data.messages[0].content.slice(1);
    assert.equal(images.length, 2);
    assert.ok(images.every(part => part.image_url.url.startsWith("data:image/jpeg;base64,")));
    assert.ok(!requests[1].data.messages[0].content[0].text.includes(temporary));
    assert.equal((await library.enqueue([source])).duplicate, 1);

    const failed = library.list({ queue: true }).items[0];
    invalid = false;
    assert.ok(await library.retry(failed.id));
    queue.kick();
    await queue.loop;
    assert.equal(library.get(failed.id).state, "done");
    assert.deepEqual(await fs.readFile(source), bytes);
    assert.equal((await fs.stat(source)).mtimeMs, before.mtimeMs);

    await library.enqueue([cancel]);
    queue.kick();
    await until(() => requests.some(entry => entry.data.messages[0].content[0].text.includes("取消演示")));
    const toCancel = library.list({ queue: true }).items[0];
    queue.cancel(toCancel.id);
    await queue.loop;
    assert.equal(library.get(toCancel.id).state, "canceled");
    await assert.rejects(analyze(config, [Buffer.from("fixture")], "超时演示", { timeoutMs: 150 }),
      { name: "TimeoutError" });

    await queue.stop();
    library.saveSetting("coverCacheRevision", 0);
    library.close();
    library = new Library(dbPath);
    assert.equal(library.get(item.id).state, "done");
    assert.equal(library.get(item.id).analysis.summary, "蓝色测试画面");
    assert.equal(library.thumb(item.id), null, "Upgrading invalidates cached covers from the old scaler.");
    const repaired = new Covers(library, tools, path.join(temporary, "frames"), () => {});
    repaired.kick();
    await repaired.loop;
    assert.ok(library.thumb(item.id)?.byteLength > 100, "The cover is rebuilt without reimporting the item.");
    assert.equal(library.get(item.id).state, "done");
    const relocated = path.join(temporary, "移动后的蓝色视频.mp4");
    await fs.rename(source, relocated);
    assert.ok(await library.relink(item.id, relocated));
    assert.equal(library.get(item.id).path, relocated);
    assert.equal(library.get(item.id).analysis.summary, "蓝色测试画面");
    assert.equal(library.list({ query: "移动后的" }).items.length, 1);
    assert.ok(library.remove(item.id));
    assert.deepEqual(await fs.readFile(relocated), bytes);
  } finally {
    playback.stop();
    await covers.stop();
    await queue.stop();
    library.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(temporary, { recursive: true, force: true });
  }
});

test("API Base and API Key discover a vision model and preserve existing credentials", async () => {
  const library = new Library(":memory:");
  const replies = [];
  let listing = true;
  let rejectPrimary = false;
  const server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/custom/v1/models") {
      if (!listing) { res.writeHead(404).end(); return; }
      res.end(JSON.stringify({ data: [
        { id: "example-embedding", input_modalities: ["text"] },
        { id: "gpt-4o-mini" },
        { id: "service-vision", architecture: { input_modalities: ["text", "image"] } },
      ] }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    replies.push({ url: req.url, authorization: req.headers.authorization, body });
    if (rejectPrimary && body.model === "service-vision") { res.writeHead(404).end(); return; }
    res.end(JSON.stringify({ choices: [{ message: { content: "猫头鹰" } }] }));
  });
  const settings = createModelSettings(library, {
    encryptStringAsync: async value => Buffer.from("encrypted:" + value),
    decryptStringAsync: async bytes => ({ result: bytes.toString().slice("encrypted:".length) }),
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = "http://127.0.0.1:" + server.address().port + "/custom/v1/";
    const key = "fixture-key";
    const image = Buffer.from("fixture-image");
    assert.equal(await settings.save({ address, key }, image), "service-vision");
    assert.equal(settings.publicSettings().model, "service-vision");
    assert.ok(!("key" in settings.publicSettings()));
    assert.equal(replies.length, 0, "Saving an advertised vision model does not need a paid request.");
    listing = false;
    assert.equal(await settings.test({ address }, image), "service-vision");
    assert.equal(replies[0].url, "/custom/v1/chat/completions");
    assert.equal(replies[0].authorization, "Bearer " + key);
    assert.ok(replies[0].body.messages[0].content[1].image_url.url.startsWith("data:image/png;base64,"));
    listing = true;
    rejectPrimary = true;
    assert.equal(await settings.test({ address }, image), "gpt-4o-mini");
    assert.equal(await settings.save({ address }, image), "gpt-4o-mini");
  } finally {
    library.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test("unknown models recognize the ClipDen logo colors during vision discovery", async t => {
  let reply;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "custom-model" }] });
    const prompt = JSON.parse(options.body).messages[0].content[0].text;
    assert.ok(prompt.includes("颜色"));
    return Response.json({ choices: [{ message: { content: reply } }] });
  });
  for (const answer of ["青色、蓝色、绿色", "cyan, blue, green", "猫头鹰", "青色和蓝色"]) {
    reply = answer;
    const library = new Library(":memory:");
    const settings = createModelSettings(library, {
      encryptStringAsync: async value => Buffer.from(value),
    });
    try {
      const request = settings.save({ address: "https://model.example/v1", key: "fixture" }, Buffer.from("fixture-image"));
      if (answer.includes("绿") || answer.includes("green")) {
        assert.equal(await request, "custom-model");
      } else {
        await assert.rejects(request, { code: "NO_VISION" });
      }
    } finally {
      library.close();
    }
  }
});

test("download and use a loopback-only vision model without replacing the cloud credentials", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  const cloud = { address: "https://example.invalid/v1", endpoint: "https://example.invalid/v1/chat/completions",
    model: "service-vision", encrypted: Buffer.from("fixture-key").toString("base64") };
  library.saveSetting("vision", cloud);
  const settings = createModelSettings(library, {
    encryptStringAsync: async value => Buffer.from(value),
    decryptStringAsync: async bytes => ({ result: bytes.toString() }),
  });
  let installed;
  let pulls = 0;
  const chosenModel = localModels[0].id;
  let imageRequests = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://example.invalid/v1/models") {
      assert.equal(options.headers.authorization, "Bearer fixture-key");
      return Response.json({ data: [{ id: "service-vision" }] });
    }
    assert.ok(url.startsWith("http://127.0.0.1:11434/"));
    assert.equal(options.redirect, "error");
    const route = new URL(url).pathname;
    if (route === "/api/tags") return Response.json({ models: installed ? [{ name: installed }] : [] });
    const body = JSON.parse(options.body);
    assert.equal(body.model, chosenModel);
    assert.equal(options.headers.authorization, undefined);
    if (route === "/api/pull") {
      assert.equal(body.stream, true);
      installed = body.model;
      pulls++;
      return Response.json({ status: "success" });
    }
    assert.equal(route, "/api/chat");
    assert.equal(body.options.num_ctx, 8192);
    assert.equal(body.truncate, false);
    assert.equal(body.stream, false);
    const message = body.messages[0];
    assert.equal(typeof message.content, "string");
    assert.equal(message.images.length, imageRequests++ ? 2 : 1);
    assert.ok(message.images.every(image => image === Buffer.from("fixture-image").toString("base64")));
    return Response.json({ message: {
      content: JSON.stringify({ summary: "一只猫头鹰", tags: ["猫头鹰"] }),
    } });
  });

  const image = Buffer.from("fixture-image");
  const local = { source: "local", model: chosenModel };
  assert.equal(settings.source(), "cloud");
  await assert.rejects(settings.save(local, image), { code: "OLLAMA_MODEL_MISSING" });
  await assert.rejects(downloadLocalModel("other-model"), { code: "BAD_MODEL" });
  await downloadLocalModel(chosenModel);
  await downloadLocalModel(chosenModel);
  assert.equal(pulls, 1);
  assert.equal(await settings.test(local, image), chosenModel);
  assert.equal(settings.source(), "cloud");
  assert.equal(await settings.save(local, image), chosenModel);
  assert.equal(settings.selectedLocal(), chosenModel);
  assert.equal(settings.source(), "local");
  assert.equal(settings.cloudSettings().hasKey, true);
  const config = await settings.load();
  assert.deepEqual((await analyze(config, [image, image], "test.mp4")).tags, ["猫头鹰"]);
  assert.deepEqual(library.setting("vision", null), cloud);
  assert.equal(await settings.save({ source: "cloud", address: cloud.address }, image), cloud.model);
  assert.equal((await settings.load()).key, "fixture-key");
});

test("local video analysis expands the Ollama context without discarding any frames", async t => {
  const config = { endpoint: "http://127.0.0.1:11434/api/chat", model: localModels[0].id, local: true };
  const frames = Array.from({ length: 6 }, (_, index) => Buffer.from("frame-" + index));
  const contexts = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, config.endpoint);
    const body = JSON.parse(options.body);
    assert.equal(body.truncate, false);
    assert.deepEqual(body.messages[0].images, frames.map(frame => frame.toString("base64")));
    contexts.push(body.options.num_ctx);
    if (contexts.length === 1) {
      return Response.json({ error: "request (8230 tokens) exceeds the available context size (8192 tokens), try increasing it" },
        { status: 400 });
    }
    return Response.json({ message: { content: '{"summary":"六帧画面","tags":["测试"]}' } });
  });
  assert.deepEqual((await analyze(config, frames, "fixture.mp4")).tags, ["测试"]);
  assert.deepEqual(contexts, [8192, 12288]);
});

test("cloud presets use their own image endpoints and keep provider keys separate", async t => {
  const library = new Library(":memory:");
  t.after(() => library.close());
  const settings = createModelSettings(library, {
    encryptStringAsync: async value => Buffer.from(value),
    decryptStringAsync: async bytes => ({ result: bytes.toString() }),
  });
  let expected;
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, expected.address + "/chat/completions");
    assert.equal(options.headers.authorization, "Bearer key-" + expected.id);
    const body = JSON.parse(options.body);
    assert.equal(body.model, expected.model);
    assert.equal(body.messages[0].content[1].type, "image_url");
    return Response.json({ choices: [{ message: { content: "猫头鹰" } }] });
  });
  const image = Buffer.from("fixture-image");
  for (const provider of cloudProviders.filter(provider => provider.address)) {
    expected = provider;
    assert.ok(provider.keyUrl.startsWith("https://"));
    await assert.rejects(settings.save({ provider: provider.id }, image), { code: "KEY_REQUIRED" });
    assert.equal(await settings.save({ provider: provider.id, key: "key-" + provider.id,
      address: "https://untrusted.invalid" }, image), provider.model);
    assert.equal(settings.cloudSettings().provider, provider.id);
  }
  assert.equal(fetch.mock.callCount(), 5);
  expected = cloudProviders.find(provider => provider.id === "deepseek");
  await settings.save({ provider: expected.id }, image);
  assert.equal((await settings.load()).key, "key-deepseek");
  assert.ok(Object.values(settings.cloudProfiles()).filter(Boolean).every(profile => profile.hasKey && !profile.encrypted));
  assert.equal(settings.selectedLocal(), localModel);
});

test("Ollama pull identifies rejected redirects and hides signed URLs", async t => {
  const address = "http://127.0.0.1:21983";
  let detail = 'Get "https://blob.example/?X-Amz-Signature=test": redirect target not allowed: resolves to non-public 198.18.0.68';
  t.mock.method(globalThis, "fetch", async url => {
    assert.ok(url.startsWith(address));
    if (url.endsWith("/api/tags")) return Response.json({ models: [] });
    return Response.json({ error: detail }, { status: 500 });
  });
  await assert.rejects(downloadLocalModel(localModel, undefined, address), error =>
    error.code === "OLLAMA_PULL_ROUTE" && !error.message.includes("X-Amz"));
  detail = 'download error for https://blob.example/?X-Amz-Signature=test';
  await assert.rejects(downloadLocalModel(localModel, undefined, address), error =>
    error.code === "OLLAMA_ERROR" && !error.message.includes("X-Amz"));
});

test("Ollama setup ranks verified download connections, retries alternate sources and supports cancellation", async t => {
  const versionUrl = "http://127.0.0.1:11434/api/version";
  const statuses = [];
  const status = (message, progress) => statuses.push({ message, progress });
  const content = "not an official ZIP";
  let available = true;
  const probe = t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url, versionUrl);
    if (available) return Response.json({ version: runtimeVersion });
    throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
  });
  const emptyDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-install-test-"));
  const { PATH, LOCALAPPDATA } = process.env;
  const archiveSize = "1614941966";
  const validHead = () => new Response(null, { headers: { "content-length": archiveSize } });
  let probeArchive = async host => host === "github.com" ? validHead() : new Response(null, { status: 403 });
  let requestArchive = async () => new Response(content, { headers: { "content-length": String(Buffer.byteLength(content)) } });
  const probes = [];
  const downloads = [];
  const runtime = createOllamaRuntime({ directory: emptyDirectory, request: (url, options) => {
    const host = new URL(url).hostname;
    if (options.method === "HEAD" || options.headers?.range) {
      probes.push(host);
      return probeArchive(host, options);
    }
    downloads.push(host);
    return requestArchive(host, options);
  } });
  try {
    assert.deepEqual(await runtime.prepare({ status, download: true }),
      { address: ollamaAddress, version: runtimeVersion, managed: false });
    assert.equal(probe.mock.callCount(), 1);
    assert.deepEqual(probes, []);
    assert.deepEqual(downloads, []);
    assert.deepEqual(statuses, []);
    if (process.platform !== "win32" || process.arch !== "x64") return;

    process.env.PATH = emptyDirectory;
    process.env.LOCALAPPDATA = emptyDirectory;
    available = false;
    await assert.rejects(runtime.prepare({ status, download: true }), { code: "OLLAMA_ARCHIVE_HASH" });
    assert.deepEqual(downloads.splice(0), ["github.com", "gh-proxy.com"], "Checksum failure also tries the alternate source");
    const total = Buffer.byteLength(content);
    assert.ok(statuses.some(entry => entry.message === "正在连接 GitHub 官方…"));
    assert.deepEqual(statuses.filter(entry => entry.progress).map(entry => entry.progress),
      [{ received: 0, total }, { received: total, total }, { received: 0, total }, { received: total, total }]);
    assert.equal(statuses.at(-1).message, "正在校验 Ollama 运行包 SHA-256…");

    let officialChecked = false;
    let checkedConcurrently = false;
    probeArchive = async host => {
      if (host === "github.com") {
        await pause(50);
        officialChecked = true;
      } else {
        checkedConcurrently = !officialChecked;
      }
      return validHead();
    };
    requestArchive = async host => host === "gh-proxy.com" ? new Response(null, { status: 503 }) : new Response(content);
    await assert.rejects(runtime.prepare({ download: true }), { code: "OLLAMA_ARCHIVE_HASH" });
    assert.equal(checkedConcurrently, true);
    assert.deepEqual(downloads.splice(0), ["gh-proxy.com", "github.com"], "A faster mirror is preferred, with retry on HTTP failure");

    probeArchive = async (host, options) => {
      if (host === "gh-proxy.com" && options.headers?.range === "bytes=0-7") {
        return new Response(null, { status: 206, headers: { "content-range": "bytes 0-7/" + archiveSize } });
      }
      return new Response("interstitial"); // A 200 alone does not verify the archive.
    };
    await assert.rejects(runtime.prepare({ download: true }), { code: "OLLAMA_ARCHIVE_HASH" });
    assert.deepEqual(downloads.splice(0), ["gh-proxy.com", "github.com"], "A reachable byte-range route beats an invalid HEAD response");

    probeArchive = async () => new Response(null, { status: 403 });
    requestArchive = async () => new Response(content);
    await assert.rejects(runtime.prepare({ download: true }), { code: "OLLAMA_ARCHIVE_HASH" });
    assert.deepEqual(downloads.splice(0), ["github.com", "gh-proxy.com"], "Unsupported probes still permit ordinary downloads");

    const probing = new AbortController();
    probeArchive = async () => { probing.abort(); throw new Error("canceled"); };
    await assert.rejects(runtime.prepare({ download: true, signal: probing.signal }), { name: "AbortError" });
    assert.deepEqual(downloads, []);
    assert.deepEqual(await fs.readdir(path.join(emptyDirectory, "ollama")), []);

    const canceled = new AbortController();
    probeArchive = async () => validHead();
    requestArchive = async () => new Response(content);
    await assert.rejects(runtime.prepare({ download: true, signal: canceled.signal, status: (_message, progress) => {
      if (progress?.received) {
        assert.equal(progress.total, null);
        canceled.abort();
      }
    } }), { name: "AbortError" });

    const realSetTimeout = setTimeout;
    t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) =>
      realSetTimeout(callback, ms === 45_000 ? 500 : ms, ...args));
    const started = Promise.withResolvers();
    let downloadSignal;
    requestArchive = async (_url, options) => {
      downloadSignal = options.signal;
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(Buffer.from(content)); },
      }));
    };
    const stalled = assert.rejects(runtime.prepare({ download: true, status: (_message, progress) => {
      if (progress?.received) started.resolve();
    } }), { code: "OLLAMA_DOWNLOAD_TIMEOUT" });
    await Promise.race([started.promise, stalled.then(() => assert.fail("Stalled transfer never started"))]);
    assert.equal(downloadSignal.aborted, false);
    await stalled;
    assert.equal(downloadSignal.aborted, true);
  } finally {
    await runtime.stop();
    if (PATH === undefined) delete process.env.PATH;
    else process.env.PATH = PATH;
    if (LOCALAPPDATA === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = LOCALAPPDATA;
    await fs.rm(emptyDirectory, { recursive: true, force: true });
  }
});

test("Ollama model downloads report streamed bytes and distinguish a stalled or closed stream", async t => {
  const address = "http://127.0.0.1:21982";
  const encoder = new TextEncoder();
  let streamBody;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === address + "/api/tags") return Response.json({ models: [] });
    assert.equal(url, address + "/api/pull");
    assert.equal(JSON.parse(options.body).stream, true);
    return new Response(new ReadableStream(streamBody));
  });
  const progress = [];
  streamBody = { start(controller) {
    for (const chunk of [
      '{"status":"pulling manifest"}\n{"status":"pulling layer",',
      '"digest":"sha256:layer","total":8,"completed":2}\n',
      '{"status":"pulling layer","digest":"sha256:layer","total":8,"completed":8}\n',
      '{"status":"verifying sha256 digest"}\n{"status":"success"}',
    ]) controller.enqueue(encoder.encode(chunk));
    controller.close();
  } };
  await downloadLocalModel(localModel, undefined, address, (message, bytes) => progress.push({ message, bytes }));
  assert.deepEqual(progress.filter(entry => entry.bytes).map(entry => entry.bytes), [
    { received: 2, total: 8, unit: "file" }, { received: 8, total: 8, unit: "file" },
  ]);
  assert.equal(progress.at(-1).message, "正在校验模型文件…");

  streamBody = { start(controller) {
    controller.enqueue(encoder.encode('{"status":"pulling manifest"}\n'));
    controller.close();
  } };
  await assert.rejects(downloadLocalModel(localModel, undefined, address), { code: "OLLAMA_PULL_DISCONNECTED" });

  const realSetTimeout = setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) =>
    realSetTimeout(callback, ms === 90_000 ? 100 : ms, ...args));
  let duplicateEvents;
  streamBody = {
    start(controller) {
      const chunk = encoder.encode('{"status":"pulling layer","digest":"sha256:layer","total":8,"completed":2}\n');
      controller.enqueue(chunk);
      duplicateEvents = setInterval(() => controller.enqueue(chunk), 25);
    },
    cancel() { clearInterval(duplicateEvents); },
  };
  try {
    await assert.rejects(downloadLocalModel(localModel, undefined, address), { code: "OLLAMA_PULL_IDLE" });
  } finally {
    clearInterval(duplicateEvents);
  }
});

test("the model network check exercises the registry and ranged CDN download separately", async () => {
  const digest = "sha256:" + "a".repeat(64);
  const results = await probeModelNetwork(async (url, options) => {
    if (url.endsWith("/qwen3-vl/manifests/2b-instruct")) return Response.json({ layers: [{ digest, size: 2_000_000 }] });
    assert.ok(url.endsWith("/blobs/" + digest));
    assert.equal(options.headers.range, "bytes=0-0");
    return new Response("x", { status: 206, headers: { "content-range": "bytes 0-0/2000000" } });
  }, localModel);
  assert.deepEqual(results.map(({ id, reachable }) => [id, reachable]), [["registry", true], ["cdn", true]]);
});

test("Ollama model tunnel permits the official CDN Fake-IP and refuses unauthorized targets", async () => {
  assert.equal(systemProxyUrl("PROXY 127.0.0.1:7890; DIRECT"), "http://127.0.0.1:7890/");
  assert.equal(systemProxyUrl("PROXY proxy.example:80"), "http://proxy.example/");
  assert.equal(systemProxyUrl("DIRECT; PROXY 127.0.0.1:7890"), "");
  const echo = createTcpServer(socket => socket.pipe(socket)).listen(0, "127.0.0.1");
  await once(echo, "listening");
  let dialed = 0;
  const tunnel = await startModelProxy({
    resolve: async host => [{ address: host === modelCdn ? "198.18.0.68" : "127.0.0.1", family: 4 }],
    dial: options => {
      assert.deepEqual(options, { host: "198.18.0.68", family: 4, port: 443 });
      dialed++;
      return connect(echo.address().port, "127.0.0.1");
    },
  });
  const url = new URL(tunnel.url);
  const auth = "Basic " + Buffer.from(url.username + ":" + url.password).toString("base64");
  const open = (target, credentials = auth) => new Promise((resolve, reject) => {
    const call = request({
      hostname: url.hostname, port: url.port, method: "CONNECT", path: target,
      headers: { "proxy-authorization": credentials }, signal: AbortSignal.timeout(3000),
    });
    call.once("error", reject);
    call.once("connect", (response, socket) => resolve({ status: response.statusCode, socket }));
    call.end();
  });
  try {
    for (const [target, credentials, status] of [
      ["unrelated.example:443", auth, 403], [modelCdn + ":80", auth, 403],
      [modelCdn + ":443", "wrong", 403], ["registry.ollama.ai:443", auth, 502],
    ]) {
      const result = await open(target, credentials);
      result.socket.destroy();
      assert.equal(result.status, status);
    }
    const result = await open(modelCdn + ":443");
    assert.equal(result.status, 200);
    result.socket.write("test");
    const [chunk] = await once(result.socket, "data");
    assert.equal(chunk.toString(), "test");
    result.socket.destroy();
    assert.equal(dialed, 1);
  } finally {
    tunnel.close();
    await new Promise(resolve => echo.close(resolve));
  }
});

test("ClipDen-owned Ollama uses its own loopback port and stops on quit", async () => {
  if (process.platform !== "win32" || process.arch !== "x64") return;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-managed-test-"));
  const executable = path.join(directory, "ollama.exe");
  const originalPath = process.env.PATH;
  const originalLocal = process.env.LOCALAPPDATA;
  const runtime = createOllamaRuntime({
    directory, request: () => assert.fail("The compatible installed executable should be reused"),
    resolveProxy: async () => "PROXY 127.0.0.1:7890",
  });
  try {
    await fs.link(process.execPath, executable).catch(() => fs.copyFile(process.execPath, executable));
    await fs.writeFile(path.join(directory, "serve"), `
      const { createServer } = require("node:http");
      console.error("GPU diagnostic fixture");
      console.log("stdout diagnostic fixture");
      createServer((req, res) => res.end(JSON.stringify(req.url === "/api/version"
        ? { version: "${runtimeVersion}" }
        : { models: process.env.OLLAMA_MODELS, proxy: !!process.env.HTTPS_PROXY,
          parallel: process.env.OLLAMA_NUM_PARALLEL, loaded: process.env.OLLAMA_MAX_LOADED_MODELS })))
        .listen(Number(process.env.OLLAMA_HOST.split(":")[1]), "127.0.0.1");
    `);
    process.env.PATH = directory;
    process.env.LOCALAPPDATA = directory;
    const instance = await runtime.prepare({ managed: true, installedVersion: runtimeVersion, download: true });
    assert.notEqual(instance.address, ollamaAddress);
    assert.match(instance.address, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.deepEqual(await fetch(instance.address + "/test").then(response => response.json()), {
      models: path.join(directory, "ollama", "models"), proxy: true, parallel: "1", loaded: "1",
    });
    assert.equal(await runtime.prepare({ managed: true }), instance);
    assert.equal(await runtime.logDirectory(true), path.join(directory, "logs"));
    await runtime.stop();
    const log = await fs.readFile(path.join(directory, "logs", "ollama-managed.log"), "utf8");
    assert.match(log, /GPU diagnostic fixture/);
    assert.match(log, /stdout diagnostic fixture/);
    assert.match(log, /Ollama version=/);
    assert.match(log, /Ollama exited:/);
    await assert.rejects(fetch(instance.address + "/api/version"));
  } finally {
    await runtime.stop();
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    if (originalLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = originalLocal;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
