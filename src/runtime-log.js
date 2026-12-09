"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { StringDecoder } = require("node:string_decoder");

// Keep two bounded files. Logging failures must never prevent local inference.
function createRuntimeLog(file, { maxBytes = 2 * 1024 * 1024 } = {}) {
  let disabled = false;
  let size = 0;
  const streams = new Map();
  function append(line) {
    if (disabled) return;
    const clean = line.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
      .replace(/https?:\/\/[^\s"'<>]+/gi, "[地址]")
      .replace(/data:image\/[^\s"']+/gi, "[图片]")
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
    const bytes = Buffer.from(clean + "\n");
    try {
      if (size && size + bytes.length > maxBytes) {
        fs.rmSync(file + ".1", { force: true });
        fs.renameSync(file, file + ".1");
        size = 0;
      }
      fs.appendFileSync(file, bytes.subarray(0, maxBytes));
      size += Math.min(bytes.length, maxBytes);
    } catch { disabled = true; }
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    size = fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
  } catch { disabled = true; }
  append("=== ClipDen Ollama session " + new Date().toISOString() + " ===");
  return {
    file,
    write(source, chunk) {
      if (disabled) return;
      let stream = streams.get(source);
      if (!stream) streams.set(source, stream = { decoder: new StringDecoder("utf8"), pending: "" });
      const lines = (stream.pending + stream.decoder.write(chunk)).split("\n");
      stream.pending = lines.pop();
      for (const line of lines) append("[" + source + "] " + line.slice(0, 8192));
      if (stream.pending.length > 8192) {
        append("[" + source + "] " + stream.pending.slice(0, 8192) + " [已截断]");
        stream.pending = "";
      }
    },
    close() {
      for (const [source, stream] of streams) {
        const tail = stream.pending + stream.decoder.end();
        if (tail) append("[" + source + "] " + tail.slice(0, 8192));
      }
      streams.clear();
    },
  };
}

module.exports = { createRuntimeLog };
