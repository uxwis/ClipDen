"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { assertUnchanged } = require("./library");
const { extractCover } = require("./media");

class Covers {
  constructor(library, tools, temporary, changed) {
    Object.assign(this, { library, tools, temporary, changed });
    this.controller = new AbortController();
    this.loop = null;
  }

  kick() {
    if (this.loop || this.controller.signal.aborted) return;
    this.loop = this.drain().catch(error => console.error("Cover worker:", error.code || error.name))
      .finally(() => { this.loop = null; });
  }

  async drain() {
    const signal = this.controller.signal;
    while (!signal.aborted) {
      const item = this.library.nextCover();
      if (!item) return;
      let work, cover;
      try {
        const source = await this.library.resolveSource(item);
        if (!source) throw new Error("Source unavailable");
        await fs.mkdir(this.temporary, { recursive: true });
        work = await fs.mkdtemp(path.join(this.temporary, "cover-"));
        await assertUnchanged(source);
        cover = await extractCover(this.tools, source.path, work, signal);
        await assertUnchanged(source);
      } catch {
        cover = null;
      } finally {
        if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => {});
      }
      if (!signal.aborted && this.library.storeCover(item, cover) && cover) this.changed();
    }
  }

  async stop() {
    this.controller.abort();
    await this.loop;
  }
}

module.exports = { Covers };
