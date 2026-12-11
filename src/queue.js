"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { assertUnchanged } = require("./library");
const { appError, throwIfAborted } = require("./analysis");
const { extractFrames, compactFrames } = require("./media");
const { analyze } = require("./model");
const { t, format, message } = require("../ui/i18n");
const requeue = Symbol("requeue");

class Queue {
  constructor({ library, tools, temporary, model, onChange, onConfigError }) {
    Object.assign(this, { library, tools, temporary, model, onChange, onConfigError });
    this.loop = null;
    this.active = null;
    this.stopping = false;
    this.pending = false;
    this.modelReady = false;
    this.configErrorMessage = "";
    this.paused = library.setting("taggingPaused", false);
    this.removing = false;
    this.unloading = null;
    this.lastLocal = null;
  }

  get configError() { return format(this.configErrorMessage); }

  kick() {
    if (this.stopping || this.paused || this.removing || this.unloading) return;
    this.pending = true;
    if (this.loop) return;
    this.loop = this.drain().catch(error => {
      console.error("Queue error", error.code || error.name);
      this.setModelStatus(false, message("queueStopped"));
    }).finally(() => {
      this.loop = null;
      if (this.pending) this.kick();
    });
  }

  cancel(id) {
    if (this.active?.id === id) {
      this.active.controller.abort();
    } else if (this.library.get(id)?.state === "queued") {
      this.library.end(id, "canceled", t("taskCanceled"));
      this.onChange();
    }
  }

  async stop() {
    this.stopping = true;
    this.active?.controller.abort();
    await this.loop;
    await this.unloading;
  }

  setPaused(paused) {
    if (this.paused === paused) return;
    this.library.saveSetting("taggingPaused", paused);
    this.paused = paused;
    if (paused) {
      this.active?.controller.abort(requeue);
      this.unloading ??= this.releaseLocal().finally(() => {
        this.unloading = null;
        this.kick();
      });
    } else this.kick();
    this.onChange();
  }

  async releaseLocal() {
    await this.loop;
    const config = this.lastLocal;
    this.lastLocal = null;
    if (!config) return;
    try {
      const response = await fetch(config.endpoint, {
        method: "POST", headers: { "content-type": "application/json" }, redirect: "error",
        body: JSON.stringify({ model: config.model, messages: [], keep_alive: 0, stream: false }),
        signal: AbortSignal.timeout(3000),
      });
      await response.body?.cancel();
    } catch { /* The user may already have stopped the local service. */ }
  }

  async removeVideos(ids) {
    if (this.removing) throw appError("BUSY", message("actionUnavailable"));
    this.removing = true;
    try {
      if (this.active && ids.includes(this.active.id)) {
        this.active.controller.abort(requeue);
        await this.loop;
      }
      return this.library.removeMany(ids);
    } finally {
      this.removing = false;
      this.kick();
    }
  }

  setModelStatus(ready, message = "") {
    const error = format(message);
    if (this.modelReady === ready && this.configError === error) return;
    this.modelReady = ready;
    this.configErrorMessage = message;
    if (error) this.onConfigError(error);
    this.onChange();
  }

  async drain() {
    while (!this.stopping && !this.paused && !this.removing) {
      this.pending = false;
      let config;
      try { config = await this.model.load(); }
      catch (error) { this.setModelStatus(false, error.localized || error.message); return; }
      this.setModelStatus(!!config);
      if (!config || this.stopping || this.paused || this.removing) return;
      const item = this.library.takeNext();
      if (!item) return;
      const taggingPreferences = this.library.taggingPreferences();
      const controller = new AbortController();
      this.active = { id: item.id, controller };
      this.onChange();
      try { await this.run(item, config, controller.signal, taggingPreferences); }
      finally { this.active = null; this.onChange(); }
    }
  }

  async run(item, config, signal, taggingPreferences) {
    let work;
    try {
      const source = await this.library.resolveSource(item);
      if (!source) throw appError("UNAVAILABLE", message("relinkMissing"));
      item = source;
      await assertUnchanged(item);
      throwIfAborted(signal);
      await fs.mkdir(this.temporary, { recursive: true });
      work = await fs.mkdtemp(path.join(this.temporary, "video-"));
      const { frames, duration, thumbnail } = await extractFrames(this.tools, item.path, work, signal,
        { cover: !item.cover, detail: taggingPreferences.detail });
      await assertUnchanged(item);
      throwIfAborted(signal);
      this.library.extracted(item.id, duration, thumbnail);
      this.onChange();
      if (config.local) this.lastLocal = config;
      const result = await analyze(config, frames, item.name, {
        signal, taggingPreferences,
        prepareCompactFrames: compactSignal => compactFrames(this.tools, frames, work, compactSignal),
      });
      await assertUnchanged(item);
      throwIfAborted(signal);
      this.library.complete(item.id, result);
    } catch (error) {
      if (signal.aborted) {
        if (this.stopping || signal.reason === requeue) this.library.requeue(item.id);
        else this.library.end(item.id, "canceled", t("taskCanceled"));
      } else {
        const failure = error.code === "AI_RESULT_INVALID" ? t("taskBadResult")
          : error.code === "ENOSPC" ? t("taskNoSpace")
          : error.code === "UNAVAILABLE" ? t("taskRelink")
          : error.code || error.name === "TimeoutError" ? format(error.localized || error.message) : t("taskFailed");
        this.library.end(item.id, "failed", failure);
      }
    } finally {
      if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }
}

module.exports = { Queue };
