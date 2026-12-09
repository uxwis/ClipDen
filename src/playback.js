"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { Readable } = require("node:stream");
const { scaleFilter } = require("./media");

const mediaTypes = {
  ".avi": "video/x-msvideo", ".mkv": "video/x-matroska", ".mov": "video/quicktime", ".webm": "video/webm",
};

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end && start < size
    ? { start, end } : null;
}

async function original(request, file) {
  let handle;
  try {
    handle = await fs.open(file, "r");
    const info = await handle.stat();
    if (!info.isFile() || !info.size) return new Response(null, { status: 404 });
    const headers = {
      "content-type": mediaTypes[path.extname(file).toLowerCase()] || "video/mp4",
      "accept-ranges": "bytes",
      "cache-control": "no-store",
    };
    const range = request.headers.get("range");
    const portion = range ? byteRange(range, info.size) : { start: 0, end: info.size - 1 };
    if (!portion) {
      headers["content-range"] = "bytes */" + info.size;
      return new Response(null, { status: 416, headers });
    }
    const { start, end } = portion;
    if (range) headers["content-range"] = "bytes " + start + "-" + end + "/" + info.size;
    headers["content-length"] = String(end - start + 1);
    const init = { status: range ? 206 : 200, headers };
    if (request.method === "HEAD") return new Response(null, init);
    const stream = handle.createReadStream({ start, end, signal: request.signal });
    handle = null; // The stream closes its file handle when playback ends.
    return new Response(Readable.toWeb(stream), init);
  } catch {
    return new Response(null, { status: 404 });
  } finally {
    await handle?.close().catch(() => {});
  }
}

function createPlayback(tools) {
  const jobs = new Set();

  async function compatible(request, file, preview) {
    const info = await fs.stat(file).catch(() => null);
    if (!info?.isFile() || !info.size) return new Response(null, { status: 404 });
    const headers = { "content-type": "video/webm", "cache-control": "no-store" };
    if (request.method === "HEAD") return new Response(null, { headers });
    if (request.signal.aborted) return new Response(null, { status: 400 });
    const width = preview ? 384 : 1280;
    const height = preview ? 216 : 720;
    const child = spawn(tools.ffmpeg, [
      "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe",
      "-threads", "2", "-filter_threads", "1", "-i", file, "-map", "0:V:0",
      ...(preview ? ["-t", "8", "-an"] : ["-map", "0:a:0?", "-c:a", "libopus", "-b:a", "96k", "-ac", "2"]),
      "-sn", "-dn", "-vf", scaleFilter(width, height),
      "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8",
      "-pix_fmt", "yuv420p", "-threads", "2", "-g", "30", "-b:v", preview ? "380k" : "1800k",
      "-f", "webm", "-live", "1", "-cluster_time_limit", "500", "-flush_packets", "1", "pipe:1",
    ], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    jobs.add(child);
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    };
    child.on("error", error => child.stdout.destroy(error));
    child.once("close", () => {
      jobs.delete(child);
      request.signal.removeEventListener("abort", stop);
    });
    child.stdout.once("close", () => { if (!child.stdout.readableEnded) stop(); });
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) stop();
    return new Response(Readable.toWeb(child.stdout), { headers });
  }

  return {
    serve(request, item, mode) {
      if (!item || !["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 404 });
      return mode === "video" ? original(request, item.path) : compatible(request, item.path, mode === "preview");
    },
    stop() {
      for (const child of jobs) child.kill();
    },
  };
}

module.exports = { createPlayback };
