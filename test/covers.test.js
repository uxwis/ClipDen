"use strict";

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { promisify } = require("node:util");
const { Covers } = require("../src/covers");
const { Library } = require("../src/library");

test("visible covers preempt background work without marking it failed", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-cover-priority-"));
  const library = new Library(":memory:");
  const old = path.join(directory, "old.mp4");
  const recent = path.join(directory, "recent.mp4");
  await Promise.all([fs.writeFile(old, "older"), fs.writeFile(recent, "newer")]);
  await library.enqueue([old, recent]);
  const [recentItem, oldItem] = library.list().items;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const thumbnail = Buffer.from("system thumbnail");
  const done = [];
  const covers = new Covers(library, {}, directory, item => done.push(item.id), async file => {
    if (file === recentItem.path && !done.length) {
      started.resolve();
      await release.promise;
    }
    return thumbnail;
  });
  t.after(async () => {
    release.resolve();
    await covers.stop();
    library.close();
    await fs.rm(directory, { recursive: true, force: true });
  });

  covers.kick();
  await started.promise;
  covers.prioritize([oldItem.id]);
  release.resolve();
  await covers.loop;

  assert.deepEqual(done, [oldItem.id, recentItem.id]);
  assert.deepEqual(Buffer.from(library.thumb(oldItem.id)), thumbnail);
  assert.deepEqual(Buffer.from(library.thumb(recentItem.id)), thumbnail);
});

test("scrolling several pages prioritizes newly visible covers and displays them in place", { timeout: 25_000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-cover-scroll-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const fixture = path.join(__dirname, "../scripts/test-fixtures/cover-priority.cjs");
  const executable = await require("../scripts/dev")();
  const result = await promisify(execFile)(executable, [fixture, directory],
    { env, windowsHide: true, timeout: 20_000 });
  assert.match(result.stdout, /COVER_SCROLL_PASS/);
});
