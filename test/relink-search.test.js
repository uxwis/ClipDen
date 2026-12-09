"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { searchRelinkCandidates } = require("../src/relink-search");

async function fixture(t, originalName = "海边 日落.mp4") {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "clipden-file-search-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const root = path.join(folder, "library");
  await fs.mkdir(root);
  const item = { path: path.join(root, "missing", originalName), name: originalName, size: 32 };
  async function file(relative, size = item.size) {
    const output = path.resolve(root, relative);
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, Buffer.alloc(size));
    return output;
  }
  const search = (query, options) => searchRelinkCandidates(item, query, {
    roots: [root], indexSearch: null, everythingSearch: null, ...options,
  });
  return { root, item, search, file };
}

test("lookup combines live index and disk matches, checks files, and ranks a compatible exact title first", async t => {
  const { file, root, search } = await fixture(t);
  const exact = await file("moved/海边 日落.mp4");
  const renamed = await file("footage/日落 take 4 海边.MKV");
  const otherSize = await file("preview/海边 日落.mp4", 4);
  const still = await file("photos/海边 日落.png");
  const outside = await file("../elsewhere/海边 日落.webm");
  const directory = path.join(root, "海边 日落.avi");
  await fs.mkdir(directory);
  const updates = [];
  const result = await search("  海边  日落 ", {
    priorityDirectories: [path.dirname(exact), path.dirname(outside)],
    indexSearch: async () => [outside, still, directory, path.join(root, "海边 日落.mov"), renamed, exact, exact],
    everythingSearch: async () => [otherSize, renamed],
    onUpdate: update => updates.push(update),
  });
  assert.deepEqual(result.candidates.map(candidate => candidate.path), [exact, renamed, otherSize]);
  assert.deepEqual(result.candidates[0], {
    path: exact, name: path.basename(exact), size: 32, mtime: (await fs.stat(exact)).mtimeMs,
  });
  assert.equal(result.limited, false);
  assert.ok(updates.length && updates[0].candidates.length > 0);
});

test("queries treat punctuation as text, match case-insensitively, and see filesystem changes", async t => {
  const { root, search, file } = await fixture(t, "Director's Cut.mp4");
  const old = await file("new/Director's [40%]_CUT.MOV");
  await file("new/Directors 400-CUT.mp4");
  const offline = { indexSearch: async () => { throw new Error("index offline"); } };
  assert.deepEqual((await search("[40%]_cut director's", offline)).candidates.map(row => row.path), [old]);
  const renamed = path.join(root, "new", "Edited Cut.webm");
  await fs.rename(old, renamed);
  assert.deepEqual((await search("[40%]_cut", { indexSearch: async () => [old] })).candidates, []);
  assert.deepEqual((await search("edited", offline)).candidates.map(row => row.path), [renamed]);
  assert.deepEqual(await search("   "), { candidates: [], limited: false });
});

test("caps the list at 50 and keeps a late-discovered compatible original", async t => {
  const { search, file } = await fixture(t, "clip.mp4");
  const broad = await Promise.all(Array.from({ length: 60 }, (_, index) => file("takes/clip-" + index + ".mkv", 2)));
  const matching = await file("other/clip.mp4");
  const result = await search("clip", { indexSearch: async () => [...broad, matching] });
  assert.equal(result.candidates.length, 50);
  assert.equal(result.limited, true);
  assert.equal(new Set(result.candidates.map(row => row.path)).size, 50);
  assert.equal(result.candidates[0].path, matching);
});

test("aborting a running lookup releases its indexes and does not publish more snapshots", async t => {
  const { search, file } = await fixture(t);
  await file("found/海边 日落.mp4");
  const controller = new AbortController();
  let updates = 0;
  let interrupted = false;
  await assert.rejects(search("海边", {
    signal: controller.signal,
    indexSearch: (_, signal) => new Promise(resolve => signal.addEventListener("abort", () => {
      interrupted = true;
      resolve([]);
    }, { once: true })),
    onUpdate: () => { updates++; controller.abort(); },
  }), { name: "AbortError" });
  assert.equal(interrupted, true);
  assert.equal(updates, 1);
  await assert.rejects(search("海边", { signal: controller.signal }), { name: "AbortError" });
});

test("directory junctions cannot introduce cycles or candidates outside a searched volume", async t => {
  const { root, search, file } = await fixture(t);
  const exact = await file("kept/海边 日落.m4v");
  const outside = await file("../external/deep/海边 日落.mp4");
  const loop = path.join(root, "kept", "loop");
  await fs.symlink(root, loop, "junction");
  const externalLink = path.join(root, "external");
  await fs.symlink(path.resolve(outside, "../.."), externalLink, "junction");
  const indirect = path.join(externalLink, "deep");
  const result = await search("日落", {
    priorityDirectories: [externalLink, indirect],
    indexSearch: async () => [path.join(indirect, path.basename(outside)), path.join(loop, "kept", path.basename(exact))],
  });
  assert.deepEqual(result.candidates.map(row => row.path), [exact]);
});
