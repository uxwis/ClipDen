"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { FolderImport } = require("../src/folder-import");
const { Library } = require("../src/library");
const { mediaTools } = require("../src/media");
const { Queue } = require("../src/queue");

async function fixtures(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-folder-import-"));
  const library = new Library(":memory:");
  const importer = new FolderImport(library, () => {}, () => {});
  t.after(async () => {
    await importer.stop();
    library.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const add = async (relative, content) => {
    const file = path.join(root, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    return fs.realpath(file);
  };
  const scan = async directory => {
    importer.start(directory);
    await importer.job.work;
    const status = importer.status();
    assert.equal(status.phase, "ready");
    return status;
  };
  return { root, library, importer, add, scan };
}

test("folder preview is read-only; confirming a scoped import queues unique videos automatically", async t => {
  const { root, library, importer, add, scan } = await fixtures(t);
  const original = await add("old/park.mp4", "same video bytes");
  const backup = await add("scan/backup/park-copy.MOV", "same video bytes");
  await add("scan/work/pond.mkv", "different video!");
  await add("scan/work/deep/pond-copy.webm", "different video!");
  await add("scan/excluded/skip.avi", "leave this out");
  await add("scan/work/notes.txt", "ignore format");

  await library.enqueue([original]);
  const { id: originalId } = library.takeNext();
  library.extracted(originalId, 1, null);
  library.complete(originalId, { summary: "existing tags", tags: ["park"] });
  const status = await scan(path.join(root, "scan"));
  assert.equal(status.found, 4);
  assert.deepEqual(status.counts, { added: 2, duplicate: 2, linked: 2 });
  const options = { excluded: ["excluded"] };
  assert.deepEqual(importer.preview(status.id, options), { added: 1, duplicate: 2, linked: 2 });
  assert.deepEqual(importer.preview(status.id, { includeSubfolders: false }), { added: 0, duplicate: 0, linked: 0 });
  assert.equal(library.counts().total, 1);

  const result = await importer.import(status.id, options);
  assert.equal(result.phase, "done");
  assert.deepEqual(result.result, { added: 1, linked: 2, duplicate: 0, unavailable: 0 });
  assert.equal(library.list().total, 2);
  const pending = library.list({ pending: true });
  assert.equal(pending.total, 1);
  assert.equal(pending.items[0].state, "queued");
  assert.equal(library.get(originalId).analysis.summary, "existing tags");
  assert.equal((await library.enqueue([backup])).duplicate, 1);
  assert.equal(library.takeNext().id, pending.items[0].id);

  await fs.unlink(original);
  assert.equal((await library.resolveSource(library.get(originalId))).path, backup);
  assert.deepEqual((await library.locations(library.get(originalId))).map(source => source.available), [false, true]);
  assert.ok(library.remove(originalId));
  assert.equal(library.sources(originalId).length, 0);
  assert.equal(await fs.readFile(backup, "utf8"), "same video bytes");
});

test("cancelled scans and media replaced after preview leave unavailable files out of the library", async t => {
  const { root, library, importer, add, scan } = await fixtures(t);
  const file = await add("scan/file.mp4", "old copy");
  const canceled = importer.start(path.join(root, "scan"));
  await importer.dismiss(canceled.id);
  assert.equal(importer.status(), null);
  assert.equal(library.counts().total, 0);

  const job = await scan(path.join(root, "scan"));
  await fs.writeFile(file, "new, longer copy");
  const imported = await importer.import(job.id, {});
  assert.equal(imported.result.unavailable, 1);
  assert.equal(library.counts().total, 0);
});

test("folder imports ignore macOS metadata and dot-prefixed files and folders before preview and tagging", async t => {
  const { root, library, importer, add, scan } = await fixtures(t);
  const visible = await add("scan/park.cut.mp4", "video bytes A");
  const nested = await add("scan/edit/pond.MOV", "video bytes B");
  await add("scan/._park.cut.mp4", "AppleDouble metadata");
  await add("scan/.thumbnail.webm", "video preview cache");
  await add("scan/.cache/preview.mp4", "hidden cache");
  await add("scan/__MACOSX/park.cut.mp4", "archive metadata with a video extension");
  await add("scan/edit/__macosx/deep/pond.MOV", "nested archive metadata");
  await add("scan/edit/.cache/pond.avi", "nested hidden cache");

  const directory = path.join(root, "scan");
  const status = await scan(directory);
  assert.equal(status.found, 2);
  assert.equal(status.toCheck, 2);
  assert.equal(status.skipped, 0);
  assert.deepEqual(status.groups, [{ name: "", count: 1 }, { name: "edit", count: 1 }]);
  assert.deepEqual(status.counts, { added: 2, duplicate: 0, linked: 0 });
  await importer.import(status.id, {});
  assert.deepEqual(library.list({ pending: true }).items.map(item => item.path).sort(), [visible, nested].sort());

  await importer.dismiss(status.id);
  const metadata = await scan(path.join(directory, "__MACOSX"));
  assert.equal(metadata.found, 0);
  assert.deepEqual(metadata.groups, []);
});

test("rescanning changed content at an imported path preserves the old asset's verified backup", async t => {
  const { root, library, importer, add, scan } = await fixtures(t);
  const original = await add("scan/file.mp4", "same A");
  const backup = await add("scan/copy/file.mp4", "same A");
  let job = await scan(path.join(root, "scan"));
  const result = await importer.import(job.id, {});
  assert.equal(result.result.added, 1);
  assert.equal(result.result.linked, 1);
  const prior = library.list().items[0];
  const modified = prior.path === original ? original : backup;
  const unchanged = prior.path === original ? backup : original;
  await importer.dismiss(job.id);
  await fs.writeFile(modified, "diff B");
  await fs.utimes(modified, new Date(), new Date(Date.now() + 5000));
  job = await scan(path.join(root, "scan"));
  assert.equal(job.counts.added, 1);
  await importer.import(job.id, {});
  assert.equal(library.counts().total, 2);
  assert.equal(library.get(prior.id).path, unchanged);
  assert.equal(library.list({ pending: true }).items.some(item => item.path === modified), true);
});

test("restarting restores incomplete and previously held work in queue order", async t => {
  const { root, add } = await fixtures(t);
  const files = await Promise.all(["analyzing", "extracting", "held", "canceled", "done"].map(name =>
    add(name + ".mp4", name)));
  const database = path.join(root, "restart.sqlite");
  const library = new Library(database);
  await library.enqueue(files);
  // Older desktop development builds stored held folder imports as queued rows with this flag.
  library.db.exec("ALTER TABLE items ADD COLUMN tag_requested INTEGER NOT NULL DEFAULT 1");
  const active = library.takeNext();
  library.extracted(active.id, 1, null);
  const extracting = library.takeNext();
  library.db.prepare("UPDATE items SET tag_requested = 0 WHERE name = 'held.mp4'").run();
  library.db.prepare("UPDATE items SET state = 'done' WHERE name = 'done.mp4'").run();
  library.db.prepare("UPDATE items SET state = 'canceled' WHERE name = 'canceled.mp4'").run();
  library.close();

  const reopened = new Library(database);
  try {
    assert.deepEqual(reopened.list({ pending: true }).items.map(item => item.name), ["analyzing.mp4", "extracting.mp4", "held.mp4"]);
    assert.equal(reopened.takeNext().id, active.id);
    assert.equal(reopened.takeNext().id, extracting.id);
    assert.equal(reopened.takeNext().name, "held.mp4");
    assert.equal(reopened.takeNext(), null);
  } finally { reopened.close(); }
});

test("exiting during analysis puts the video back in the queue and the next startup finishes it", { timeout: 15_000 }, async t => {
  const { root } = await fixtures(t);
  const file = path.join(root, "video.mp4");
  const database = path.join(root, "queue.sqlite");
  const tools = mediaTools(false);
  execFileSync(tools.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=96x64:rate=4",
    "-t", "1", "-c:v", "mpeg4", file], { windowsHide: true });
  const load = () => ({ endpoint: "https://model.example.invalid/v1/chat/completions", model: "test", key: "" });
  const createQueue = library => new Queue({ library, tools, temporary: path.join(root, "frames"), model: { load },
    onChange() {}, onConfigError(error) { assert.fail(error); } });
  const started = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    started.resolve();
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  });
  const library = new Library(database);
  const queue = createQueue(library);
  try {
    await library.enqueue([file]);
    queue.kick();
    await started.promise;
    assert.equal(library.counts().analyzing, 1);
    await queue.stop();
    assert.equal(library.counts().queued, 1);
  } finally {
    await queue.stop();
    library.close();
    t.mock.restoreAll();
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{ message: { content: JSON.stringify({ summary: "蓝色画面", tags: ["蓝色"] }) } }],
  }));
  const reopened = new Library(database);
  const resumed = createQueue(reopened);
  try {
    resumed.kick();
    await resumed.loop;
    assert.equal(reopened.counts().done, 1);
    assert.equal(reopened.list({ pending: true }).total, 0);
  } finally {
    await resumed.stop();
    reopened.close();
  }
});

test("active analysis can be paused, unloaded, resumed, removed, and restored", { timeout: 15_000 }, async t => {
  const { root, library } = await fixtures(t);
  const file = path.join(root, "pause.mp4");
  const tools = mediaTools(false);
  execFileSync(tools.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=96x64:rate=4",
    "-t", "1", "-c:v", "mpeg4", file], { windowsHide: true });
  const config = { endpoint: "http://127.0.0.1:11434/api/chat", model: "test", key: "", local: true };
  const queue = new Queue({ library, tools, temporary: path.join(root, "frames"), model: { load: () => config },
    onChange() {}, onConfigError(error) { assert.fail(error); } });
  const started = [Promise.withResolvers(), Promise.withResolvers()];
  let attempts = 0;
  let unloaded;
  t.mock.method(globalThis, "fetch", async (_url, { signal, body }) => {
    const input = JSON.parse(body);
    if (input.keep_alive === 0) {
      unloaded = input;
      return Response.json({ done: true });
    }
    const active = started[attempts++];
    if (active) {
      active.resolve();
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    }
    return Response.json({ message: { content: JSON.stringify({ summary: "蓝色画面", tags: ["蓝色"] }) } });
  });
  try {
    await library.enqueue([file]);
    queue.kick();
    await started[0].promise;
    queue.setPaused(true);
    await queue.unloading;
    assert.equal(library.counts().queued, 1);
    assert.equal(library.setting("taggingPaused"), true);
    assert.deepEqual(unloaded, { model: "test", messages: [], keep_alive: 0, stream: false });
    queue.setPaused(false);
    await started[1].promise;
    const id = queue.active.id;
    assert.equal(await queue.removeVideos([id]), 1);
    await queue.loop;
    assert.equal(library.get(id), null);
    assert.equal(library.undoRemoval(), 1);
    assert.equal(library.get(id).state, "queued");
    queue.kick();
    await queue.loop;
    assert.equal(library.counts().done, 1);
  } finally { await queue.stop(); }
});

test("undoing removal restores the library record and alternate source without changing the media", async t => {
  const { root, library, importer, add, scan } = await fixtures(t);
  const original = await add("main.mp4", "same");
  const alternate = await add("backup/alt.mp4", "same");
  const status = await scan(root);
  await importer.import(status.id, {});
  const item = library.takeNext();
  const thumbnail = Buffer.from("cover");
  const analysis = { summary: "已打标", tags: ["测试"] };
  library.extracted(item.id, 1, thumbnail);
  library.complete(item.id, analysis);
  assert.equal(library.removeMany([item.id]), 1);
  assert.equal(library.get(item.id), null);
  assert.equal(library.sources(item.id).length, 0);
  assert.equal(library.undoRemoval(), 1);
  assert.deepEqual(library.get(item.id).analysis, analysis);
  assert.deepEqual(Buffer.from(library.thumb(item.id)), thumbnail);
  assert.deepEqual(new Set(library.sources(item.id).map(source => source.path)), new Set([original, alternate]));
  assert.equal(await fs.readFile(original, "utf8"), "same");
});
