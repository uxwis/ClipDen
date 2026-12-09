"use strict";

const fs = require("node:fs/promises");
const { createReadStream, createWriteStream, openSync, closeSync, readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { pipeline } = require("node:stream/promises");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const cache = path.join(root, ".cache", "ffmpeg-build");
const output = path.join(root, "vendor", "ffmpeg-lite");
const notices = path.join(__dirname, "licenses");
const ffmpeg = {
  name: "ffmpeg-8.1.3.tar.xz",
  url: "https://ffmpeg.org/releases/ffmpeg-8.1.3.tar.xz",
  sha: "7138d28c96d9d3e3af4ee3d8cad72741f8ffb40da90c1112235dea3ecd3178a3",
};
const toolkit = {
  name: "w64devkit-x64-2.11.0.7z.exe",
  url: "https://github.com/skeeto/w64devkit/releases/download/v2.11.0/w64devkit-x64-2.11.0.7z.exe",
  sha: "54c2bb9962e8a30c8270e34c5efc3d5fee579f53087fa7d435b95fbba2af7b2b",
};
const mediaPackages = [
  ["dav1d", "1.5.4-1", "ccf26c6f29fd36f5692d57fd5e0fe3becec492e0b875fd5e04f47a9582eb8b37", "libdav1d-7.dll", "dav1d"],
  ["libvpx", "1.17.0-1", "8ff6919dbb88ea26ce28d22fd81d6f0d6e200cf56a4dd81ffc2d33124fe98024", "libvpx-1.dll", "vpx"],
  ["opus", "1.6.1-2", "bb114bcf26225f50f874497ebfd6b8224fff2a20bda3f8ee45cd07ce5f02657b", "libopus-0.dll", "opus"],
  ["libwinpthread", "14.0.0.r598.ge3d18511f-1", "c35d6be83d141c8cfbb61f1637dd4b53aac8f5562d766aa26d0741c40bad4e4d", "libwinpthread-1.dll"],
  ["zlib", "1.4-2", "172541cf5e2391a402f092104988699b0163129d22be1d6b4b201bfb84af6fcf", "libz-1.dll", "zlib"],
].map(([id, version, sha, dll, pkg]) => {
  const name = "mingw-w64-ucrt-x86_64-" + id + "-" + version + "-any.pkg.tar.zst";
  const source = id === "libwinpthread" ? "winpthreads" : id;
  return { id, name, sha, dll, pkg, url: "https://mirror.msys2.org/mingw/ucrt64/" + name,
    source: "https://mirror.msys2.org/mingw/sources/mingw-w64-" + source + "-" + version + ".src.tar.zst" };
});
const options = [
  "--target-os=mingw32", "--arch=x86_64", "--enable-shared", "--disable-static",
  "--disable-autodetect", "--disable-network", "--disable-doc", "--disable-debug",
  "--disable-ffplay", "--disable-x86asm", "--enable-small", "--extra-ldflags=-static-libgcc",
  "--disable-hwaccels", "--enable-libdav1d", "--enable-libvpx", "--enable-libopus", "--enable-zlib",
  "--disable-encoders", "--enable-encoder=mjpeg,mpeg4,libvpx_vp8,libopus",
  "--disable-demuxers", "--enable-demuxer=mov,avi,matroska,m4v,image2,image2pipe,jpeg_pipe,mjpeg",
  "--disable-muxers", "--enable-muxer=image2,mp4,mov,null,webm", "--disable-outdevs",
  "--disable-indevs", "--enable-indev=lavfi",
  "--disable-protocols", "--enable-protocol=file,pipe",
  "--disable-filters", "--enable-filter=scale,format,aformat,transpose,hflip,vflip,rotate,setsar,setpts,null,anull,trim,atrim,aresample,color,testsrc2,sine",
];
const buildKey = createHash("sha256")
  .update([ffmpeg.sha, toolkit.sha, ...mediaPackages.map(item => item.sha), ...options].join("\n")).digest("hex");
const binaries = ["ffmpeg.exe", "ffprobe.exe"];

function command(file, args, options = {}) {
  execFileSync(file, args, { windowsHide: true, stdio: "inherit", ...options });
}

function make(file, args, options, logPath) {
  const fd = openSync(logPath, "w");
  try {
    command(file, args, { ...options, stdio: ["ignore", fd, fd] });
  } catch (error) {
    console.error(readFileSync(logPath, "utf8").trim().split(/\r?\n/).slice(-24).join("\n"));
    throw error;
  } finally {
    closeSync(fd);
  }
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest("hex");
}

async function download(artifact) {
  const file = path.join(cache, artifact.name);
  if (await sha256(file).catch(() => "") === artifact.sha) return file;
  const temp = file + ".part";
  try {
    const response = await fetch(artifact.url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok || !response.body) throw new Error(artifact.name + ": HTTP " + response.status);
    await pipeline(response.body, createWriteStream(temp));
    if (await sha256(temp) !== artifact.sha) throw new Error("Checksum mismatch: " + artifact.name);
    await fs.rename(temp, file);
    return file;
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function verify(directory) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.toLowerCase() === "path") delete env[name];
  env.Path = path.join(process.env.SystemRoot, "System32");
  for (const binary of binaries) {
    execFileSync(path.join(directory, binary), ["-version"], { windowsHide: true, env });
  }
  const decoders = execFileSync(path.join(directory, "ffmpeg.exe"), ["-hide_banner", "-decoders"],
    { encoding: "utf8", windowsHide: true, env });
  if (!/^\s*V[.A-Z]{5}\s+png\s/m.test(decoders)) throw new Error("FFmpeg was built without the PNG video decoder.");
}

async function prepare() {
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("Build on Windows x64.");
  const current = await fs.readFile(path.join(output, "build-key.txt"), "utf8").catch(() => "");
  if (current.trim() === buildKey) {
    verify(output);
    await fs.cp(notices, output, { recursive: true });
    return;
  }
  await fs.mkdir(cache, { recursive: true });
  const [sourceArchive, kitArchive, ...archives] = await Promise.all([ffmpeg, toolkit, ...mediaPackages].map(download));
  const staging = path.join(cache, "native-" + buildKey.slice(0, 12));
  await fs.mkdir(staging, { recursive: true });
  const source = path.join(staging, "ffmpeg-8.1.3");
  const kit = path.join(cache, "w64devkit", "bin");
  const shell = path.join(kit, "sh.exe");
  const decoder = path.join(staging, "ucrt64");
  const pkgDir = path.join(decoder, "lib", "pkgconfig");
  for (const [index, item] of mediaPackages.entries()) {
    if (!await fs.stat(path.join(decoder, "bin", item.dll)).catch(() => null)) {
      command("tar.exe", ["-xf", archives[index], "-C", staging, "ucrt64"]);
    }
    if (item.pkg) {
      const pc = path.join(pkgDir, item.pkg + ".pc");
      const config = await fs.readFile(pc, "utf8");
      await fs.writeFile(pc, config.replace(/^prefix=.*$/m, () => "prefix=${pcfiledir}/../.."));
    }
  }
  if (!await fs.stat(shell).catch(() => null)) command("tar.exe", ["-xf", kitArchive, "-C", cache]);
  if (!await fs.stat(path.join(source, "configure")).catch(() => null)) {
    command("tar.exe", ["-xf", sourceArchive, "-C", staging]);
  }
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(path|shell|cc|cxx|ld|cflags|ldflags|tmp|temp|tmpdir|pkg_config_.*)$/i.test(key)) delete env[key];
  }
  const temp = path.join(staging, "tmp");
  await fs.mkdir(temp, { recursive: true });
  env.Path = [kit, path.join(decoder, "bin"), path.join(process.env.SystemRoot, "System32")].join(";");
  env.SHELL = "sh";
  env.TMP = env.TEMP = temp;
  env.TMPDIR = temp.replaceAll("\\", "/");
  env.PKG_CONFIG_LIBDIR = pkgDir;
  if (!await fs.stat(path.join(source, "ffbuild", "config.mak")).catch(() => null)) {
    console.log("Configuring FFmpeg for ClipDen…");
    command(shell, ["./configure", ...options], { cwd: source, env });
  }
  const jobs = Math.min(12, Math.max(1, os.availableParallelism() - 1));
  console.log("Building FFmpeg and ffprobe…");
  make(path.join(kit, "make.exe"), ["-j" + jobs, "V=1", "LN_S=cp -f", "ffmpeg.exe", "ffprobe.exe"],
    { cwd: source, env }, path.join(staging, "make.log"));
  await fs.mkdir(output, { recursive: true });
  for (const binary of binaries) await fs.copyFile(path.join(source, binary), path.join(output, binary));
  for (const directory of (await fs.readdir(source)).filter(name => /^lib(?:av|sw)/.test(name))) {
    const folder = path.join(source, directory);
    for (const name of await fs.readdir(folder)) {
      if (/-\d+\.dll$/i.test(name)) await fs.copyFile(path.join(folder, name), path.join(output, name));
    }
  }
  await fs.copyFile(path.join(source, "COPYING.LGPLv2.1"), path.join(output, "COPYING.LGPLv2.1"));
  for (const item of mediaPackages) {
    await fs.copyFile(path.join(decoder, "bin", item.dll), path.join(output, item.dll));
    const licenses = path.join(decoder, "share", "licenses", item.id);
    for (const notice of await fs.readdir(licenses).catch(() => [])) {
      await fs.copyFile(path.join(licenses, notice), path.join(output, item.id + "-" + notice));
    }
  }
  await fs.cp(notices, output, { recursive: true });
  await fs.writeFile(path.join(output, "sources.txt"), [
    "FFmpeg 8.1.3, built as LGPL shared libraries.",
    "Corresponding source: " + ffmpeg.url,
    "Source SHA-256: " + ffmpeg.sha,
    "Toolchain: " + toolkit.url,
    ...mediaPackages.flatMap(item => [item.id + " binary: " + item.url, item.id + " source: " + item.source]),
    "Configure: " + options.join(" "),
    "",
  ].join("\n"));
  verify(output);
  await fs.writeFile(path.join(output, "build-key.txt"), buildKey + "\n");
  console.log("Prepared ClipDen media tools in " + output);
}

prepare().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
