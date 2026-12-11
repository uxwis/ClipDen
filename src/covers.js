"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { assertUnchanged } = require("./library");
const { extractCover } = require("./media");
const { runAbortable } = require("./analysis");

class Covers {
  constructor(library, tools, temporary, changed, systemThumbnail) {
    Object.assign(this, { library, tools, temporary, changed, systemThumbnail });
    this.controller = new AbortController();
    this.loop = null;
    this.priority = [];
    this.active = null;
    this.systemPending = false;
  }

  prioritize(ids) {
    this.priority = ids.filter(id => id !== this.active?.id && this.library.coverTarget(id));
    if (this.priority.length && this.active && !ids.includes(this.active.id)) this.active.controller.abort();
    this.kick();
  }

  next() {
    while (this.priority.length) {
      const item = this.library.coverTarget(this.priority.shift());
      if (item) return item;
    }
    return this.library.nextCover();
  }

  async systemCover(file, signal) {
    if (!this.systemThumbnail || this.systemPending) return null;
    this.systemPending = true;
    // The Windows provider can't be canceled. Keep just one native request in
    // flight and let FFmpeg take over if the provider takes too long.
    const native = Promise.resolve().then(() => this.systemThumbnail(file))
      .finally(() => { this.systemPending = false; });
    const thumbnail = await runAbortable(() => native, { signal, timeoutMs: 1400 }).catch(() => null);
    signal.throwIfAborted();
    return thumbnail?.length ? { thumbnail } : null;
  }

  kick() {
    if (this.loop || this.controller.signal.aborted) return;
    this.loop = this.drain().catch(error => console.error("Cover worker:", error.code || error.name))
      .finally(() => { this.loop = null; });
  }

  async drain() {
    while (!this.controller.signal.aborted) {
      const item = this.next();
      if (!item) return;
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, this.controller.signal]);
      this.active = { id: item.id, controller };
      let work, cover;
      try {
        const source = await this.library.resolveSource(item);
        if (!source) throw new Error("Source unavailable");
        await assertUnchanged(source);
        signal.throwIfAborted();
        cover = await this.systemCover(source.path, signal);
        if (!cover) {
          await fs.mkdir(this.temporary, { recursive: true });
          work = await fs.mkdtemp(path.join(this.temporary, "cover-"));
          cover = await extractCover(this.tools, source.path, work, signal);
        }
        await assertUnchanged(source);
      } catch {
        cover = null;
      } finally {
        if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => {});
        this.active = null;
      }
      if (signal.aborted) continue;
      const updated = this.library.storeCover(item, cover);
      if (updated?.cover) this.changed(updated);
    }
  }

  async stop() {
    this.controller.abort();
    await this.loop;
  }
}

module.exports = { Covers };
