"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { VIDEO_EXTENSIONS } = require("./media");

const execute = promisify(execFile);

function cliDirectories() {
  const installations = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
    .filter(Boolean).map(base => path.join(base, "Everything"));
  return [...new Set([...installations, ...(process.env.PATH || "").split(path.delimiter)]
    .map(dir => dir.replace(/^"|"$/g, "")).filter(dir => /^[a-z]:[\\/]/i.test(dir)))];
}

async function searchEverythingIndex(query, signal, { directories = cliDirectories(), run = execute } = {}) {
  signal?.throwIfAborted();
  const words = query.match(/[\p{L}\p{N}]+/gu);
  if (!words || !directories.length) return [];
  // Only pass word tokens to ES. Filename punctuation is matched literally
  // against the returned paths in relink-search, even if it is ES query syntax.
  for (const directory of directories) {
    const exe = path.join(directory, "es.exe");
    const stat = await fs.stat(exe).catch(() => null);
    signal?.throwIfAborted();
    if (!stat?.isFile()) continue;
    const { stdout } = await run(exe, [
      "-n", "512", "-cp", "65001", "-txt", "-full-path-and-name",
      "ext:" + VIDEO_EXTENSIONS.join(";"), ...words,
    ], { signal, windowsHide: true, timeout: 2500, encoding: "utf8", maxBuffer: 2 * 1024 * 1024 });
    return stdout.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  }
  return [];
}

module.exports = { searchEverythingIndex };
