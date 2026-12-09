"use strict";

const { message } = require("../ui/i18n");
const fs = require("node:fs/promises");
const { existsSync } = require("node:fs");
const { execFile } = require("node:child_process");
const path = require("node:path");
const { chooseFrameTimes, throwIfAborted, appError } = require("./analysis");
const { mostDetailed } = require("../ui/tagging-preferences");

const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v", "avi", "mkv", "webm"];

function mediaTools(packaged, resources) {
  const bundled = path.join(__dirname, "../vendor/ffmpeg-lite");
  const directory = packaged ? path.join(resources, "ffmpeg")
    : existsSync(path.join(bundled, "build-key.txt")) ? bundled : path.join(__dirname, "../vendor/ffmpeg");
  const executable = name => {
    const filename = name + (process.platform === "win32" ? ".exe" : "");
    const binary = path.join(directory, filename);
    return packaged || existsSync(binary) ? binary : filename;
  };
  return { ffmpeg: executable("ffmpeg"), ffprobe: executable("ffprobe") };
}

function run(file, args, signal) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {
      windowsHide: true,
      timeout: 180_000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout) => {
      signal?.removeEventListener("abort", cancel);
      if (signal?.aborted) {
        try { throwIfAborted(signal); } catch (abort) { reject(abort); }
      } else if (error?.code === "ENOENT") {
        reject(appError("MEDIA_TOOL_MISSING", message("ffmpegMissing")));
      } else if (error?.killed) {
        reject(appError("MEDIA_TIMEOUT", message("readTimedOut")));
      } else if (error) {
        reject(appError("MEDIA_INVALID", message("readFramesFailed")));
      } else {
        resolve(stdout);
      }
    });
    const cancel = () => child.kill();
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
  });
}

const inputOptions = ["-v", "error", "-protocol_whitelist", "file,pipe"];

function scaleFilter(width, height = width) {
  // Accurate rounding avoids the broken MMX vertical scaler in our build
  // of FFmpeg, which is compiled without external x86 assembly.
  return "scale=w='min(" + width + ",iw)':h='min(" + height + ",ih)'" +
    ":force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic+accurate_rnd";
}

async function videoDuration(tools, input, signal) {
  const info = await run(tools.ffprobe, [
    ...inputOptions, "-select_streams", "V:0", "-show_entries", "stream=codec_type:format=duration",
    "-of", "json", "-i", input,
  ], signal);
  const metadata = JSON.parse(info);
  if (!metadata.streams?.length) throw appError("MEDIA_INVALID", message("noVideoTrack"));
  return Number(metadata.format?.duration) || 0;
}

async function writeFrame(tools, input, output, time, size, quality, signal) {
  const seek = time > 0 ? ["-ss", time.toFixed(6)] : [];
  await run(tools.ffmpeg, [
    ...inputOptions, "-nostdin", "-y", "-threads", "2", "-filter_threads", "1",
    ...seek, "-i", input, "-map", "0:V:0", "-an", "-sn", "-frames:v", "1",
    // Damaged H.264 frames can change the decoder's range metadata. Always
    // convert to full-range JPEG explicitly instead of relying on negotiation.
    "-vf", scaleFilter(size) + ":out_range=full", "-pix_fmt", "yuvj420p",
    "-q:v", String(quality), "-update", "1", output,
  ], signal);
  return fs.readFile(output).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
}

async function extractCover(tools, input, work, signal) {
  const duration = await videoDuration(tools, input, signal);
  const output = path.join(work, "cover.jpg");
  const position = Math.min(duration * 0.12, 2);
  let thumbnail = await writeFrame(tools, input, output, position, 384, 5, signal);
  if (!thumbnail?.length && position > 0) thumbnail = await writeFrame(tools, input, output, 0, 384, 5, signal);
  if (!thumbnail?.length) throw appError("MEDIA_INVALID", message("noCover"));
  return { duration, thumbnail };
}

async function extractFrames(tools, input, work, signal, { cover = true, detail } = {}) {
  const duration = await videoDuration(tools, input, signal);
  const frames = [];

  async function frameAt(time, index) {
    const output = path.join(work, "frame-" + index + ".jpg");
    const frame = await writeFrame(tools, input, output, time, 960, 3, signal);
    if (frame?.length) frames.push({ path: output, bytes: frame });
  }

  const times = chooseFrameTimes(duration, detail);
  for (const [index, time] of times.entries()) await frameAt(time, index);
  if (!frames.length && duration > 0) await frameAt(0, 0);
  if (!frames.length) throw appError("MEDIA_INVALID", message("noFrames"));

  const thumbnail = cover ? await writeFrame(tools, frames[Math.floor(frames.length / 2)].path,
    path.join(work, "thumb.jpg"), 0, 384, 5, signal) : null;
  const samples = [];
  for (const { bytes } of frames) {
    if (detail !== mostDetailed || !samples.some(sample => sample.equals(bytes))) samples.push(bytes);
  }
  return { frames: samples, duration, thumbnail };
}

async function compactFrames(tools, frames, work, signal) {
  const compact = [];
  for (const [index, frame] of frames.entries()) {
    throwIfAborted(signal);
    const input = path.join(work, "compact-input-" + index + ".jpg");
    await fs.writeFile(input, frame);
    const bytes = await writeFrame(tools, input, path.join(work, "compact-" + index + ".jpg"), 0, 512, 4, signal);
    if (!bytes?.length) throw appError("MEDIA_INVALID", message("noCompactFrame"));
    compact.push(bytes);
  }
  return compact;
}

module.exports = { VIDEO_EXTENSIONS, mediaTools, extractCover, extractFrames, compactFrames, scaleFilter };
