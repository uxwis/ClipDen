"use strict";

const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { VIDEO_EXTENSIONS } = require("./media");
const { searchEverythingIndex } = require("./everything-search");

const run = promisify(execFile);
const extensions = new Set(VIDEO_EXTENSIONS.map(ext => "." + ext));
const MAX_RESULTS = 50;
const normalize = text => text.normalize("NFC").toLowerCase();
const pathKey = file => process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file);

function localRoots(item) {
  const nearby = [os.homedir(), path.dirname(item.path)];
  if (process.platform !== "win32") return nearby;
  try {
    const kernel = require("koffi").load("kernel32.dll");
    const mask = kernel.func("GetLogicalDrives", "uint32", [])();
    const type = kernel.func("GetDriveTypeW", "uint", ["str16"]);
    const drives = [];
    for (let letter = 0; letter < 26; letter++) {
      if (!(mask & (1 << letter))) continue;
      const root = String.fromCharCode(65 + letter) + ":\\";
      if ([2, 3].includes(type(root))) drives.push(root); // Removable and fixed local drives.
    }
    if (drives.length) return drives;
  } catch { /* Locally known folders are still searchable without drive discovery. */ }
  return nearby.filter(directory => /^[A-Z]:\\/i.test(directory));
}

// Use data in the environment so no part of the title is interpreted by PowerShell.
// Windows Search is optional. The directory walker runs even when its service is stopped.
const windowsSearchScript = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
  "$connection = New-Object -ComObject ADODB.Connection",
  "$connection.Open('Provider=Search.CollatorDSO;Extended Properties=\"Application=Windows\";')",
  "$rows = $connection.Execute($env:CLIPDEN_RELINK_SQL)",
  "while (!$rows.EOF) { [Console]::WriteLine($rows.Fields.Item(0).Value); $rows.MoveNext() }",
  "$rows.Close()",
  "$connection.Close()",
].join("\n");

async function searchWindowsIndex(query, signal) {
  if (process.platform !== "win32") return [];
  // The broad index prefilter only uses letters/numbers. The full literal query,
  // including punctuation and whitespace-separated terms, is checked in JavaScript.
  const words = [...new Set(query.match(/[\p{L}\p{N}]+/gu) || [])];
  if (!words.length) return [];
  const terms = words.sort((a, b) => b.length - a.length).slice(0, 8)
    .map(word => "System.FileName LIKE '%" + word + "%'").join(" AND ");
  const types = Array.from(extensions, ext => "System.FileExtension = '" + ext + "'").join(" OR ");
  const sql = "SELECT TOP 512 System.ItemPathDisplay FROM SystemIndex WHERE SCOPE='file:' AND (" + types
    + ") AND " + terms;
  const executable = path.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const { stdout } = await run(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", windowsSearchScript], {
    windowsHide: true, timeout: 8000, maxBuffer: 2 * 1024 * 1024, signal,
    env: { ...process.env, CLIPDEN_RELINK_SQL: sql },
  });
  return stdout.split(/\r?\n/).filter(Boolean);
}

function withinRoots(file, roots) {
  return roots.some(root => {
    const relative = path.relative(root, file);
    return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
  });
}

async function readDirectory(directories, startingPoints, { signal, matches, consider }) {
  signal?.throwIfAborted();
  const directory = directories.pop();
  let entries;
  try {
    // Library folders can themselves be below a junction to a different volume.
    if (startingPoints.has(pathKey(directory)) && pathKey(await fs.realpath(directory)) !== pathKey(directory)) return;
    if (!(await fs.lstat(directory)).isDirectory()) return;
    entries = await fs.opendir(directory, { bufferSize: 128 });
  } catch { return; }
  try {
    for await (const entry of entries) {
      signal?.throwIfAborted();
      if (entry.isDirectory()) {
        if (/^(\$recycle\.bin|system volume information)$/i.test(entry.name)) continue;
        const child = path.join(directory, entry.name);
        if (!startingPoints.has(pathKey(child))) directories.push(child);
      } else if (entry.isFile() && matches(entry.name)) {
        await consider(path.join(directory, entry.name));
      }
    }
  } catch (error) {
    signal?.throwIfAborted();
    // A removable drive, file, or directory may disappear during enumeration.
    if (!error.code) throw error;
  }
}

async function searchRelinkCandidates(item, query, {
  signal, onUpdate, priorityDirectories = [], roots = localRoots(item), indexSearch = searchWindowsIndex,
  everythingSearch = searchEverythingIndex,
} = {}) {
  signal?.throwIfAborted();
  const search = normalize(query.trim());
  const terms = search.split(/\s+/u);
  if (!search || !roots.length) return { candidates: [], limited: false };
  const original = pathKey(item.path);
  const originalName = normalize(item.name);
  const matches = name => {
    if (!extensions.has(path.extname(name).toLowerCase())) return false;
    const normalized = normalize(name);
    return terms.every(term => normalized.includes(term));
  };
  const rank = candidate => {
    const name = normalize(candidate.name);
    const stem = path.parse(name).name;
    return Number(candidate.size === item.size) * 8 + Number(name === originalName) * 4
      + Number(stem === search || name === search) * 2 + Number(name.startsWith(search));
  };
  const compare = (a, b) => rank(b) - rank(a) || a.path.localeCompare(b.path);
  const candidates = [];
  let limited = false;
  const snapshot = () => ({ candidates: [...candidates], limited });
  let timer;
  let lastUpdate = 0;
  function publish() {
    if (!onUpdate || signal?.aborted || timer) return;
    const emit = () => {
      timer = undefined;
      lastUpdate = Date.now();
      if (!signal?.aborted) onUpdate(snapshot());
    };
    const delay = lastUpdate + 100 - Date.now();
    if (delay > 0) timer = setTimeout(emit, delay);
    else emit();
  }

  async function consider(file) {
    signal?.throwIfAborted();
    const name = path.basename(file);
    if (!path.isAbsolute(file) || !matches(name) || !withinRoots(file, roots)) return;
    // An index may know both a junction alias and its target. Use the actual
    // location for scope checking, de-duplication, display and the subsequent relink.
    const canonical = await fs.realpath(file).catch(() => null);
    if (!canonical || !withinRoots(canonical, roots) || !matches(path.basename(canonical))) return;
    const key = pathKey(canonical);
    if (key === original) return;
    const stat = await fs.lstat(canonical).catch(() => null);
    signal?.throwIfAborted();
    if (!stat?.isFile() || candidates.some(row => pathKey(row.path) === key)) return;
    const candidate = { path: canonical, name: path.basename(canonical), size: stat.size, mtime: stat.mtimeMs };
    if (candidates.length === MAX_RESULTS) {
      const firstOverflow = !limited;
      limited = true;
      if (compare(candidate, candidates[MAX_RESULTS - 1]) >= 0) {
        if (firstOverflow) publish();
        return;
      }
      candidates.pop();
    }
    candidates.push(candidate);
    candidates.sort(compare);
    publish();
  }

  const parent = path.dirname(item.path);
  const preferred = [parent, ...priorityDirectories, ...["Videos", "Downloads", "Desktop", "Documents"]
    .map(folder => path.join(os.homedir(), folder)), path.dirname(parent)];
  const startingPoints = new Map();
  for (const directory of [...preferred, ...roots]) {
    if (path.isAbsolute(directory) && withinRoots(directory, roots)) {
      startingPoints.set(pathKey(directory), directory);
    }
  }
  // Each known location keeps a depth-first stack. Rotate after every directory,
  // so a large branch on one disk cannot stall the other disks or library folders.
  const pending = Array.from(startingPoints.values(), directory => [directory]);
  async function traverse() {
    while (pending.length) {
      const branch = pending.shift();
      await readDirectory(branch, startingPoints, { signal, matches, consider });
      if (branch.length) pending.push(branch);
    }
  }
  async function indexed(provider) {
    if (!provider) return;
    let files;
    try { files = await provider(search, signal); } catch { signal?.throwIfAborted(); return; }
    for (const file of files) await consider(file);
  }

  try {
    // Limit concurrent enumerations while giving nearby folders and the index a head start.
    await Promise.all([indexed(indexSearch), indexed(everythingSearch), traverse(), traverse(), traverse()]);
    signal?.throwIfAborted();
    return snapshot();
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { searchRelinkCandidates, searchWindowsIndex };
