"use strict";

const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { setImmediate: yieldTurn } = require("node:timers/promises");
const { inspectVideo } = require("./library");
const { VIDEO_EXTENSIONS } = require("./media");

const extensions = new Set(VIDEO_EXTENSIONS.map(extension => "." + extension));
const ignored = new Set(["$recycle.bin", "system volume information", "__macosx"]);
const commitSize = 64;

function ignoredEntry(name) {
  return name.startsWith(".") || ignored.has(name.toLowerCase());
}

async function unchanged(video) {
  const stats = await fs.lstat(video.path).catch(() => null);
  return !!stats?.isFile() && stats.size === video.size && stats.mtimeMs === video.mtime;
}

async function digest(video, signal) {
  signal.throwIfAborted();
  if (!await unchanged(video)) return null;
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(video.path, { signal, highWaterMark: 512 * 1024 })) hash.update(chunk);
    return await unchanged(video) ? hash.digest("hex") : null;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

function selection(job, { excluded = [], includeSubfolders = true } = {}) {
  const excludedGroups = new Set(excluded);
  return job.videos.filter(video => !video.problem && (includeSubfolders || !video.group) && !excludedGroups.has(video.group));
}

function summarize(videos) {
  const hashes = new Set();
  let duplicate = 0;
  let linked = 0;
  for (const video of videos) {
    const repeated = !!(video.existing || video.match || (video.hash && hashes.has(video.hash)));
    if (repeated) {
      duplicate++;
      if (!video.existing) linked++;
    }
    if (video.hash) hashes.add(video.hash);
  }
  return { added: videos.length - duplicate, duplicate, linked };
}

class FolderImport {
  constructor(library, onStatus, onCommit) {
    Object.assign(this, { library, onStatus, onCommit });
    this.job = null;
  }

  status(job = this.job) {
    if (!job) return null;
    const { id, phase, root, current, found, checked, toCheck, skipped, issues, groups, counts, result } = job;
    return { id, phase, root, current, found, checked, toCheck, skipped, issues, groups, counts, result };
  }

  publish(job, force = false) {
    if (this.job !== job || (!force && Date.now() - job.lastUpdate < 180)) return;
    job.lastUpdate = Date.now();
    this.onStatus(this.status(job));
  }

  start(root) {
    if (this.job) return this.status();
    const job = { id: randomUUID(), controller: new AbortController(), phase: "scan", root, current: root,
      videos: [], found: 0, checked: 0, toCheck: 0, skipped: 0, issues: [], lastUpdate: 0 };
    this.job = job;
    job.work = this.scan(job).catch(() => {
      if (job.controller.signal.aborted) return;
      job.phase = "failed";
      this.publish(job, true);
    });
    return this.status(job);
  }

  issue(job, file) {
    job.skipped++;
    if (job.issues.length < 12) job.issues.push(file);
  }

  async scan(job) {
    const signal = job.controller.signal;
    job.root = await fs.realpath(job.root);
    const pending = ignoredEntry(path.basename(job.root)) ? [] : [{ directory: job.root, group: "" }];
    const sizes = new Map();
    const groups = new Map();
    const seen = new Set();
    while (pending.length) {
      signal.throwIfAborted();
      const { directory, group } = pending.pop();
      job.current = directory;
      this.publish(job);
      try {
        if (!(await fs.lstat(directory)).isDirectory()) { this.issue(job, directory); continue; }
        const entries = await fs.opendir(directory, { bufferSize: 128 });
        for await (const entry of entries) {
          signal.throwIfAborted();
          if (ignoredEntry(entry.name)) continue;
          const file = path.join(directory, entry.name);
          if (entry.isDirectory()) {
            pending.push({ directory: file, group: group || entry.name });
          } else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) {
            const video = await inspectVideo(file).catch(() => null);
            if (!video) { this.issue(job, file); continue; }
            const relative = path.relative(job.root, video.path);
            if (path.isAbsolute(relative) || relative.split(path.sep)[0] === ".." || seen.has(video.key)) continue;
            seen.add(video.key);
            const record = { ...video, group };
            job.videos.push(record);
            groups.set(group, (groups.get(group) || 0) + 1);
            if (!sizes.has(video.size)) sizes.set(video.size, []);
            sizes.get(video.size).push(record);
            job.found++;
            this.publish(job);
          }
        }
      } catch {
        signal.throwIfAborted();
        this.issue(job, directory);
      }
    }
    job.phase = "checking";
    job.toCheck = job.found;
    this.publish(job, true);
    for (const [size, videos] of sizes) {
      signal.throwIfAborted();
      await this.checkSize(job, size, videos);
      job.checked += videos.length;
      this.publish(job);
      if (job.checked % 32 < videos.length) await yieldTurn();
    }
    signal.throwIfAborted();
    job.phase = "ready";
    job.groups = Array.from(groups, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
    job.counts = summarize(selection(job));
    this.publish(job, true);
  }

  async checkSize(job, size, videos) {
    const signal = job.controller.signal;
    const existing = this.library.sameSize(size);
    for (const video of videos) {
      const old = this.library.findSource(video.key);
      video.existing = old?.size === size && old.mtime === video.mtime;
    }
    if (videos.every(video => video.existing) || (videos.length === 1 && !existing.length)) return;
    const byHash = new Map();
    const digests = new Map();
    const getDigest = video => {
      const key = JSON.stringify([video.path, video.size, video.mtime]);
      if (!digests.has(key)) digests.set(key, digest(video, signal));
      return digests.get(key);
    };
    for (const item of existing) {
      const sources = this.library.sources(item.id);
      const primary = sources.find(source => source.is_primary);
      if (!primary) continue;
      let hash = item.hash;
      for (const source of sources) {
        if (hash) break;
        job.current = source.path;
        this.publish(job);
        hash = await getDigest(source);
      }
      if (hash && !byHash.has(hash)) byHash.set(hash, { id: item.id, key: primary.path_key, size, mtime: primary.mtime });
    }
    for (const video of videos) {
      if (video.existing) continue;
      job.current = video.path;
      this.publish(job);
      video.hash = await getDigest(video);
      if (video.hash) video.match = byHash.get(video.hash);
      else { video.problem = true; this.issue(job, video.path); }
    }
  }

  preview(id, options) {
    if (this.job?.id !== id || this.job.phase !== "ready") return null;
    return summarize(selection(this.job, options));
  }

  async import(id, options) {
    const job = this.job;
    if (job?.id !== id || job.phase !== "ready") return this.status();
    const selected = selection(job, options);
    if (!selected.length) return this.status();
    job.phase = "committing";
    job.groups = undefined;
    const total = { added: 0, linked: 0, duplicate: 0, unavailable: 0 };
    job.result = total;
    this.publish(job, true);
    const commit = async () => {
      for (let offset = 0; offset < selected.length; offset += commitSize) {
        job.controller.signal.throwIfAborted();
        const batch = selected.slice(offset, offset + commitSize);
        const valid = [];
        for (const video of batch) {
          if (await unchanged(video)) valid.push(video);
          else total.unavailable++;
        }
        const result = this.library.importScanned(valid);
        for (const key of Object.keys(total)) total[key] += result[key];
        this.publish(job);
      }
    };
    job.work = commit();
    try {
      await job.work;
      job.phase = "done";
    } catch {
      job.phase = "failed";
    } finally {
      if (total.added || total.linked) this.onCommit();
      job.videos = [];
      this.publish(job, true);
    }
    return this.status(job);
  }

  async dismiss(id) {
    const job = this.job;
    if (job?.id !== id || job.phase === "committing") return this.status();
    this.job = null;
    job.controller.abort();
    this.onStatus(null);
    return null;
  }

  async stop() {
    this.job?.controller.abort();
    await this.job?.work?.catch(() => {});
  }
}

module.exports = { FolderImport };
