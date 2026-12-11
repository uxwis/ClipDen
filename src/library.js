"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { VIDEO_EXTENSIONS } = require("./media");
const { appError } = require("./analysis");
const tagging = require("../ui/tagging-preferences");
const { message } = require("../ui/i18n");

const ACTIVE = ["extracting", "analyzing"];
const RETRYABLE = ["failed", "canceled", "interrupted"];
const COVER_CACHE_REVISION = 1;
const MOV_COVER_RETRY_REVISION = 1;
const COLUMNS = `id, path, name, size, mtime, duration, state, error, analysis,
  thumbnail IS NOT NULL AS cover, updated_at`;

async function inspectVideo(input) {
  if (typeof input !== "string" || !path.isAbsolute(input) ||
      !VIDEO_EXTENSIONS.includes(path.extname(input).slice(1).toLowerCase())) {
    throw appError("UNSUPPORTED", message("videoOnly"));
  }
  let canonical, stats;
  try {
    canonical = await fs.realpath(input);
    stats = await fs.stat(canonical);
  } catch {
    throw appError("UNAVAILABLE", message("inaccessibleFile"));
  }
  if (!stats.isFile()) throw appError("UNSUPPORTED", message("videoOnly"));
  const key = process.platform === "win32" ? canonical.toLowerCase() : canonical;
  return { path: canonical, key, name: path.basename(canonical), size: stats.size, mtime: stats.mtimeMs };
}

async function fileAvailable(file) {
  return (await fs.stat(file).catch(() => null))?.isFile() === true;
}

async function assertUnchanged(item) {
  const current = await inspectVideo(item.path);
  if (current.size !== item.size || current.mtime !== item.mtime) {
    throw appError("SOURCE_CHANGED", message("sourceChanged"));
  }
}

function decode(row) {
  return row ? { ...row, analysis: row.analysis ? JSON.parse(row.analysis) : null } : null;
}

class Library {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL, path_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        size INTEGER NOT NULL, mtime REAL NOT NULL, duration REAL,
        state TEXT NOT NULL CHECK (state IN (
          'queued', 'extracting', 'analyzing', 'done', 'failed', 'canceled', 'interrupted'
        )),
        error TEXT, analysis TEXT, thumbnail BLOB, cover_failed INTEGER NOT NULL DEFAULT 0,
        queued_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS items_queue ON items (state, queued_at, id);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS item_sources (
        path_key TEXT PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        path TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS item_sources_item ON item_sources (item_id);
    `);
    const columns = new Set(this.db.prepare("PRAGMA table_info(items)").all().map(column => column.name));
    for (const [name, type] of Object.entries({ cover_failed: "INTEGER NOT NULL DEFAULT 0", content_hash: "TEXT" })) {
      if (!columns.has(name)) this.db.exec(`ALTER TABLE items ADD COLUMN ${name} ${type}`);
    }
    this.db.exec(`PRAGMA foreign_keys = ON;
      CREATE INDEX IF NOT EXISTS items_content ON items (size, content_hash);
      CREATE INDEX IF NOT EXISTS items_cover_needed ON items (id) WHERE thumbnail IS NULL AND cover_failed = 0;`);
    if (this.setting("coverCacheRevision", 0) < COVER_CACHE_REVISION) {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.db.prepare("UPDATE items SET thumbnail = NULL, cover_failed = 0, updated_at = ? WHERE thumbnail IS NOT NULL OR cover_failed <> 0")
          .run(Date.now());
        this.saveSetting("coverCacheRevision", COVER_CACHE_REVISION);
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
    if (this.setting("movCoverRetryRevision", 0) < MOV_COVER_RETRY_REVISION) {
      this.db.prepare(`UPDATE items SET cover_failed = 0
        WHERE cover_failed <> 0 AND lower(name) LIKE '%.mov'`).run();
      this.saveSetting("movCoverRetryRevision", MOV_COVER_RETRY_REVISION);
    }
    if (!this.setting("systemCoverRetry", false)) {
      this.db.prepare("UPDATE items SET cover_failed = 0 WHERE cover_failed <> 0 AND thumbnail IS NULL").run();
      this.saveSetting("systemCoverRetry", true);
    }
    this.db.prepare(`UPDATE items SET state = 'queued', error = NULL, updated_at = ?
      WHERE state IN ('extracting', 'analyzing', 'interrupted')`).run(Date.now());
  }

  close() { this.db.close(); }

  get(id) {
    return decode(this.db.prepare("SELECT " + COLUMNS + " FROM items WHERE id = ?").get(id));
  }

  thumb(id) {
    return this.db.prepare("SELECT thumbnail FROM items WHERE id = ?").get(id)?.thumbnail;
  }

  nextCover() {
    return this.db.prepare(`SELECT id, path, size, mtime FROM items
      WHERE thumbnail IS NULL AND cover_failed = 0 ORDER BY id DESC LIMIT 1`).get();
  }

  coverTarget(id) {
    return this.db.prepare(`SELECT id, path, size, mtime FROM items
      WHERE id = ? AND thumbnail IS NULL AND cover_failed = 0`).get(id);
  }

  storeCover(item, cover) {
    return this.db.prepare(`UPDATE items SET thumbnail = ?, duration = COALESCE(duration, ?),
      cover_failed = ?, updated_at = CASE WHEN ? = 0 THEN ? ELSE updated_at END
      WHERE id = ? AND path = ? AND size = ? AND mtime = ? AND thumbnail IS NULL
      RETURNING id, path, size, mtime, duration, updated_at, thumbnail IS NOT NULL AS cover`)
      .get(cover?.thumbnail ?? null, cover?.duration ?? null, Number(!cover), Number(!cover), Date.now(),
        item.id, item.path, item.size, item.mtime);
  }

  async enqueue(inputs) {
    const stats = { added: 0, duplicate: 0, unsupported: 0, unavailable: 0, busy: 0 };
    const inspected = [];
    for (const input of inputs) {
      try { inspected.push(await inspectVideo(input)); }
      catch (error) { stats[error.code === "UNSUPPORTED" ? "unsupported" : "unavailable"]++; }
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const get = this.db.prepare("SELECT id, state, size, mtime FROM items WHERE path_key = ?");
      const insert = this.db.prepare(`INSERT INTO items (path, path_key, name, size, mtime, state, queued_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`);
      const replace = this.db.prepare(`UPDATE items SET path = ?, name = ?, size = ?, mtime = ?, state = 'queued',
        content_hash = NULL,
        analysis = NULL, thumbnail = NULL, cover_failed = 0, duration = NULL, error = NULL, queued_at = ?, updated_at = ? WHERE id = ?`);
      const now = Date.now();
      for (const video of inspected) {
        let old = get.get(video.key);
        const alternate = !old && this.findSource(video.key);
        if (alternate?.size === video.size && alternate.mtime === video.mtime) {
          stats.duplicate++;
          continue;
        }
        if (alternate) this.detachSource(alternate);
        if (old?.size === video.size && old.mtime === video.mtime) {
          stats.duplicate++;
        } else if (old && ACTIVE.includes(old.state)) {
          stats.busy++;
        } else {
          if (old && this.detachSource(this.findSource(video.key))) old = null;
          if (old) replace.run(video.path, video.name, video.size, video.mtime, now, now, old.id);
          else insert.run(video.path, video.key, video.name, video.size, video.mtime, now, now);
          stats.added++;
        }
      }
      this.db.exec("COMMIT");
      return stats;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  list({ query = "", tag = "", queue = false, pending = false, page = 0, batches = 1 } = {}) {
    const terms = [];
    const parameters = [];
    if (query) {
      const needle = query.toLowerCase();
      terms.push(`(instr(lower(name), ?) > 0 OR instr(lower(json_extract(analysis, '$.summary')), ?) > 0
        OR EXISTS (SELECT 1 FROM json_each(analysis, '$.tags') WHERE instr(lower(value), ?) > 0))`);
      parameters.push(needle, needle, needle);
    }
    if (tag) {
      terms.push("EXISTS (SELECT 1 FROM json_each(analysis, '$.tags') WHERE value = ?)");
      parameters.push(tag);
    }
    if (pending) terms.push("state IN ('queued', 'extracting', 'analyzing')");
    else if (queue) terms.push("state <> 'done'");
    const where = terms.length ? " WHERE " + terms.join(" AND ") : "";
    const batchSize = pending ? 6 : 48;
    const order = pending ? "(state = 'queued'), queued_at, id"
      : queue ? "CASE state WHEN 'extracting' THEN 0 WHEN 'analyzing' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, id DESC"
        : "id DESC";
    const total = this.db.prepare("SELECT count(*) AS n FROM items" + where).get(...parameters).n;
    const pages = Math.max(1, Math.ceil(total / batchSize));
    const index = Math.min(page, pages - 1);
    const offset = index * batchSize;
    const limit = batchSize * Math.min(batches, pages - index);
    const items = this.db.prepare("SELECT " + COLUMNS + " FROM items" + where + `
      ORDER BY ${order} LIMIT ? OFFSET ?`).all(...parameters, limit, offset).map(decode);
    return { items, total, page: index, offset, pages, counts: this.counts() };
  }

  counts() {
    const states = this.db.prepare("SELECT state, count(*) AS n FROM items GROUP BY state").all();
    const counts = Object.fromEntries(states.map(({ state, n }) => [state, n]));
    counts.total = states.reduce((sum, row) => sum + row.n, 0);
    return counts;
  }

  pendingRange(offset, limit) {
    const counts = this.counts();
    const active = (counts.extracting || 0) + (counts.analyzing || 0);
    const total = active + (counts.queued || 0);
    const start = Math.min(offset, Math.max(0, total - limit));
    const running = start < active ? this.db.prepare(`SELECT ${COLUMNS} FROM items
      WHERE state IN ('extracting', 'analyzing') ORDER BY queued_at, id LIMIT ? OFFSET ?`).all(limit, start) : [];
    const queued = this.db.prepare(`SELECT ${COLUMNS} FROM items
      WHERE state = 'queued' ORDER BY queued_at, id LIMIT ? OFFSET ?`)
      .all(limit - running.length, Math.max(0, start - active));
    const items = [...running, ...queued].map(decode);
    return { items, total, active, offset: start };
  }

  tagDirectory() {
    const entries = "json_each(items.analysis, '$.tags') AS tags";
    const valid = "tags.type = 'text' AND tags.value <> ''";
    const tags = this.db.prepare(`SELECT tags.value AS tag, count(DISTINCT items.id) AS n
      FROM items, ${entries} WHERE ${valid}
      GROUP BY tags.value ORDER BY n DESC, tags.value`).all();
    const taggedVideoCount = this.db.prepare(`SELECT count(*) AS n FROM items
      WHERE EXISTS (SELECT 1 FROM ${entries} WHERE ${valid})`).get().n;
    return { counts: this.counts(), tags, taggedVideoCount };
  }

  takeNext() {
    return decode(this.db.prepare(`UPDATE items SET state = 'extracting', updated_at = ?
      WHERE id = (SELECT id FROM items WHERE state = 'queued' ORDER BY queued_at, id LIMIT 1)
      RETURNING ${COLUMNS}`).get(Date.now()));
  }

  extracted(id, duration, thumbnail) {
    this.db.prepare(`UPDATE items SET state = 'analyzing', duration = ?, thumbnail = COALESCE(thumbnail, ?), updated_at = ?
      WHERE id = ? AND state = 'extracting'`).run(duration, thumbnail, Date.now(), id);
  }

  complete(id, analysis) {
    this.db.prepare(`UPDATE items SET state = 'done', analysis = ?, error = NULL, updated_at = ?
      WHERE id = ? AND state = 'analyzing'`).run(JSON.stringify(analysis), Date.now(), id);
  }

  end(id, state, error) {
    this.db.prepare(`UPDATE items SET state = ?, error = ?, updated_at = ?
      WHERE id = ? AND state IN ('queued', 'extracting', 'analyzing')`).run(state, error, Date.now(), id);
  }

  requeue(id) {
    this.db.prepare(`UPDATE items SET state = 'queued', error = NULL, updated_at = ?
      WHERE id = ? AND state IN ('extracting', 'analyzing')`)
      .run(Date.now(), id);
  }

  async retry(id) {
    const item = this.get(id);
    if (!item || !RETRYABLE.includes(item.state)) return false;
    const video = await inspectVideo(item.path);
    const now = Date.now();
    const changed = video.size !== item.size || video.mtime !== item.mtime;
    return this.db.prepare(`UPDATE items SET state = 'queued', size = ?, mtime = ?, error = NULL, cover_failed = 0,
      duration = CASE WHEN ? THEN NULL ELSE duration END, thumbnail = CASE WHEN ? THEN NULL ELSE thumbnail END,
      analysis = NULL, queued_at = ?, updated_at = ?
      WHERE id = ? AND state = ? AND path = ?`)
      .run(video.size, video.mtime, Number(changed), Number(changed), now, now, id, item.state, item.path).changes > 0;
  }

  recentDirectories() {
    const rows = this.db.prepare("SELECT path FROM items ORDER BY id DESC LIMIT 128").all();
    return Array.from(new Set(rows.map(row => path.dirname(row.path))));
  }

  findSource(key) {
    return this.db.prepare(`SELECT id AS item_id, path_key, path, size, mtime, state, 1 AS is_primary FROM items WHERE path_key = ?
      UNION ALL SELECT item_id, path_key, path, size, mtime, NULL, 0 FROM item_sources WHERE path_key = ?`).get(key, key);
  }

  sources(id) {
    return this.db.prepare(`SELECT path_key, path, size, mtime, 1 AS is_primary FROM items WHERE id = ?
      UNION ALL SELECT path_key, path, size, mtime, 0 FROM item_sources WHERE item_id = ?`).all(id, id);
  }

  async locations(item) {
    const sources = this.sources(item.id);
    return Promise.all(sources.map(async source => {
      const stat = await fs.stat(source.path).catch(() => null);
      const changed = !!stat?.isFile() && sources.length > 1 &&
        (stat.size !== source.size || stat.mtimeMs !== source.mtime);
      return { path: source.path, primary: !!source.is_primary, available: !!stat?.isFile() && !changed, changed };
    }));
  }

  async resolveSource(item) {
    if (!item) return item;
    const sources = this.sources(item.id);
    if (sources.length < 2) return item;
    for (const source of sources) {
      const stat = await fs.stat(source.path).catch(() => null);
      if (stat?.isFile() && stat.size === source.size && stat.mtimeMs === source.mtime) return { ...item, path: source.path, mtime: source.mtime };
    }
    return null;
  }

  detachSource(source) {
    if (!source.is_primary) return this.db.prepare("DELETE FROM item_sources WHERE path_key = ?").run(source.path_key).changes;
    const alternate = this.db.prepare("SELECT * FROM item_sources WHERE item_id = ? ORDER BY path_key LIMIT 1").get(source.item_id);
    if (!alternate) return 0;
    this.db.prepare("UPDATE items SET path = ?, path_key = ?, name = ?, mtime = ?, updated_at = ? WHERE id = ?")
      .run(alternate.path, alternate.path_key, path.basename(alternate.path), alternate.mtime, Date.now(), source.item_id);
    this.db.prepare("DELETE FROM item_sources WHERE path_key = ?").run(alternate.path_key);
    return 1;
  }

  sameSize(size) {
    return this.db.prepare("SELECT id, size, content_hash AS hash FROM items WHERE size = ? ORDER BY (state = 'done') DESC, id").all(size);
  }

  importScanned(videos) {
    const results = { added: 0, linked: 0, duplicate: 0, unavailable: 0 };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const exact = this.db.prepare("SELECT id FROM items WHERE size = ? AND content_hash = ? ORDER BY (state = 'done') DESC, id LIMIT 1");
      const known = this.db.prepare("SELECT id FROM items WHERE id = ? AND path_key = ? AND size = ? AND mtime = ? AND (content_hash IS NULL OR content_hash = ?)");
      const cache = this.db.prepare("UPDATE items SET content_hash = ? WHERE id = ?");
      const insert = this.db.prepare(`INSERT INTO items (path, path_key, name, size, mtime, state,
        content_hash, queued_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?)`);
      const replace = this.db.prepare(`UPDATE items SET path = ?, name = ?, size = ?, mtime = ?,
        state = 'queued', analysis = NULL, duration = NULL, thumbnail = NULL,
        cover_failed = 0, error = NULL, content_hash = ?, queued_at = ?, updated_at = ? WHERE id = ?`);
      const link = this.db.prepare("INSERT INTO item_sources (path_key, item_id, path, size, mtime) VALUES (?, ?, ?, ?, ?)");
      const now = Date.now();
      for (const video of videos) {
        const old = this.findSource(video.key);
        if (old?.size === video.size && old.mtime === video.mtime) {
          if (video.hash) cache.run(video.hash, old.item_id);
          results.duplicate++;
          continue;
        }
        if (old?.is_primary && ACTIVE.includes(old.state)) { results.unavailable++; continue; }
        const hashed = video.hash && exact.get(video.size, video.hash);
        const match = video.match;
        const previous = !hashed && match && known.get(match.id, match.key, match.size, match.mtime, video.hash);
        const same = hashed || previous;
        if (old && same?.id === old.item_id) {
          const table = old.is_primary ? "items" : "item_sources";
          this.db.prepare(`UPDATE ${table} SET mtime = ? WHERE path_key = ?`).run(video.mtime, video.key);
          cache.run(video.hash, same.id);
          results.duplicate++;
          continue;
        }
        const replaceId = old && !this.detachSource(old) ? old.item_id : null;
        if (same) {
          if (replaceId) this.remove(replaceId);
          cache.run(video.hash, same.id);
          link.run(video.key, same.id, video.path, video.size, video.mtime);
          results.linked++;
        } else if (replaceId) {
          replace.run(video.path, video.name, video.size, video.mtime, video.hash ?? null, now, now, replaceId);
          results.added++;
        } else {
          insert.run(video.path, video.key, video.name, video.size, video.mtime, video.hash ?? null, now, now);
          results.added++;
        }
      }
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async relink(id, input) {
    const item = this.get(id);
    if (!item || ACTIVE.includes(item.state)) return false;
    if (await fileAvailable(item.path)) throw appError("STILL_AVAILABLE", message("stillAvailable"));
    const video = await inspectVideo(input);
    if (item.size !== video.size) throw appError("DIFFERENT_VIDEO", message("differentVideo"));
    if (this.findSource(video.key)) {
      throw appError("EXISTS", message("pathExists"));
    }
    return this.db.prepare(`UPDATE items SET path = ?, path_key = ?, name = ?, mtime = ?, content_hash = NULL, cover_failed = 0, updated_at = ?
      WHERE id = ? AND path = ? AND size = ? AND state NOT IN ('extracting', 'analyzing')`)
      .run(video.path, video.key, video.name, video.mtime, Date.now(), id, item.path, item.size).changes > 0;
  }

  remove(id) {
    return this.db.prepare("DELETE FROM items WHERE id = ? AND state NOT IN ('extracting', 'analyzing')")
      .run(id).changes > 0;
  }

  removeMany(ids) {
    this.db.exec(`CREATE TEMP TABLE IF NOT EXISTS removed_items AS SELECT * FROM items WHERE 0;
      CREATE TEMP TABLE IF NOT EXISTS removed_sources AS SELECT * FROM item_sources WHERE 0;`);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.discardRemoval();
      const { changes } = this.db.prepare(`INSERT INTO removed_items SELECT * FROM items
        WHERE id IN (SELECT value FROM json_each(?)) AND state NOT IN ('extracting', 'analyzing')`).run(JSON.stringify(ids));
      if (!changes) {
        this.db.exec("ROLLBACK");
        return 0;
      }
      this.db.exec(`INSERT INTO removed_sources SELECT * FROM item_sources WHERE item_id IN (SELECT id FROM removed_items);
        DELETE FROM items WHERE id IN (SELECT id FROM removed_items);
        COMMIT;`);
      return changes;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  undoRemoval() {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const { changes } = this.db.prepare(`INSERT INTO items SELECT * FROM removed_items AS old
        WHERE NOT EXISTS (SELECT 1 FROM items WHERE id = old.id OR path_key = old.path_key)
          AND NOT EXISTS (SELECT 1 FROM item_sources WHERE path_key = old.path_key)`).run();
      this.db.exec(`INSERT INTO item_sources SELECT * FROM removed_sources AS old
        WHERE item_id IN (SELECT id FROM items)
          AND NOT EXISTS (SELECT 1 FROM items WHERE path_key = old.path_key)
          AND NOT EXISTS (SELECT 1 FROM item_sources WHERE path_key = old.path_key);`);
      this.discardRemoval();
      this.db.exec("COMMIT");
      return changes;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  discardRemoval() {
    this.db.exec("DELETE FROM removed_items; DELETE FROM removed_sources;");
  }

  setting(key, fallback) {
    const value = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value;
    return value === undefined ? fallback : JSON.parse(value);
  }

  taggingPreferences() {
    const current = this.setting(tagging.key);
    return current === undefined ? tagging.fromLegacy(this.setting(tagging.legacyKey)) : tagging.normalize(current);
  }

  saveSetting(key, value) {
    this.db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, JSON.stringify(value));
  }
}

module.exports = { Library, ACTIVE, fileAvailable, assertUnchanged, inspectVideo };
