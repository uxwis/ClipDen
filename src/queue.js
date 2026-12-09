"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { assertUnchanged } = require("./library");
const { appError, throwIfAborted } = require("./analysis");
const { extractFrames, compactFrames } = require("./media");
const { analyze } = require("./model");
const { t, format, message } = require("../ui/i18n");

class Queue {
  constructor({ library, tools, temporary, model, onChange, onConfigError }) {
    Object.assign(this, { library, tools, temporary, model, onChange, onConfigError });
    this.loop = null;
    this.active = null;
    this.stopping = false;
    this.pending = false;
    this.modelReady = false;
    this.configErrorMessage = "";
  }

  get configError() { return format(this.configErrorMessage); }

  kick() {
    if (this.stopping) return;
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
    while (!this.stopping) {
      this.pending = false;
      let config;
      try { config = await this.model.load(); }
      catch (error) { this.setModelStatus(false, error.localized || error.message); return; }
      this.setModelStatus(!!config);
      if (!config || this.stopping) return;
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
      const result = await analyze(config, frames, item.name, {
        signal, taggingPreferences,
        prepareCompactFrames: compactSignal => compactFrames(this.tools, frames, work, compactSignal),
      });
      await assertUnchanged(item);
      throwIfAborted(signal);
      this.library.complete(item.id, result);
    } catch (error) {
      if (signal.aborted) {
        if (this.stopping) this.library.requeue(item.id);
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
