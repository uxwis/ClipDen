// Adapted from Flowith Agents Film scripts/render.mjs (Derek Nee, MIT).
// The page renders a specific time; Chrome samples a 180-degree shutter; FFmpeg averages it.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [mode, target, ...args] = process.argv.slice(2);
if (!["stills", "video"].includes(mode)) {
  throw new Error("Use stills <directory> <seconds...> or video <file> <fps> <from> <to> <subframes>");
}

const chromium = [
  process.env.CHROME_PATH,
  join(process.env.PROGRAMFILES || "C:/Program Files", "Google", "Chrome", "Application", "chrome.exe"),
  join(process.env.LOCALAPPDATA || "C:/Users/wis/AppData/Local", "ms-playwright", "chromium-1248", "chrome-win64", "chrome.exe"),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find(path => path && existsSync(path));
if (!chromium) throw new Error("Set CHROME_PATH to the path of Chrome or Chromium.");
const browser = await puppeteer.launch({
  executablePath: chromium,
  headless: true,
  pipe: true,
  args: ["--force-color-profile=srgb", "--hide-scrollbars", "--allow-file-access-from-files",
    "--disable-gpu-vsync", ...(process.env.FILM_GPU === "1" ? [] : ["--disable-gpu"])],
  protocolTimeout: 120_000,
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  page.on("pageerror", error => console.error("[page]", error.message));
  const url = pathToFileURL(join(root, "src", "clipden.html"));
  if (process.env.PLATE_FOLDER) url.searchParams.set("plateFolder", process.env.PLATE_FOLDER);
  await page.goto(url.href, { waitUntil: "load" });
  const duration = await page.evaluate(async () => {
    await window.READY;
    return window.DURATION;
  });
  const renderAt = (t, tc) => page.evaluate((time, centre) => {
    window.__TC = centre;
    return window.render(time);
  }, t, tc);

  if (mode === "stills") {
    const folder = resolve(target || join(root, "out", "stills"));
    mkdirSync(folder, { recursive: true });
    const times = args.length ? args.map(Number) : [2.25, 6.25, 9.75, 14.1, 17.25];
    for (const t of times) {
      if (!Number.isFinite(t) || t < 0 || t >= duration) throw new Error(`Invalid still time: ${t}`);
      await renderAt(t, t);
      await page.screenshot({ path: join(folder, `t${t.toFixed(2).padStart(5, "0")}.png`) });
    }
  } else {
    const [fps, from, to, sub] = [args[0] ?? 60, args[1] ?? 0, args[2] ?? duration, args[3] ?? 4].map(Number);
    if (!Number.isInteger(fps) || fps < 1 || !Number.isInteger(sub) || sub < 1 || sub > 8 ||
      !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > duration || from >= to) {
      throw new Error("Invalid frame rate, shutter samples or time range.");
    }
    const frames = Math.round((to - from) * fps);
    const shutter = 0.5 / fps;
    const filters = sub > 1
      ? ["-vf", `tmix=frames=${sub},select='not(mod(n+1\\,${sub}))',setpts=N/(${fps}*TB)`]
      : [];
    const output = resolve(target);
    const temporary = `${output}.part.mp4`;
    mkdirSync(dirname(output), { recursive: true });
    const ffmpeg = spawn(process.env.FFMPEG_PATH || "ffmpeg",
      ["-y", "-v", "error", "-filter_threads", "2", "-threads", "2", "-f", "image2pipe", "-framerate",
        String(fps * sub), "-vcodec", "mjpeg", "-i", "-", ...filters, "-r", String(fps), "-frames:v",
        String(frames), "-c:v", "libx264", "-threads", "3", "-preset", "slow", "-crf", "13",
        "-pix_fmt", "yuv420p", temporary], { stdio: ["pipe", "inherit", "inherit"] });
    let pipeError;
    ffmpeg.stdin.on("error", error => { pipeError = error; });
    const ended = once(ffmpeg, "close");
    ended.catch(() => {});
    const cdp = await page.createCDPSession();
    const start = Date.now();
    try {
      for (let i = 0; i < frames; i++) {
        const tc = from + i / fps;
        for (let k = 0; k < sub; k++) {
          const t = Math.max(0, tc + (sub > 1 ? (k / (sub - 1) - 0.5) * shutter : 0));
          await renderAt(t, tc);
          const { data } = await cdp.send("Page.captureScreenshot",
            { format: "jpeg", quality: 98, optimizeForSpeed: true, fromSurface: true });
          if (pipeError) throw pipeError;
          if (!ffmpeg.stdin.write(Buffer.from(data, "base64"))) {
            await Promise.race([once(ffmpeg.stdin, "drain"), ended.then(() => { throw new Error("FFmpeg closed early"); })]);
          }
        }
        if (i % 60 === 0) console.log(`${from}s: frame ${i}/${frames}, ${Math.round((Date.now() - start) / 1000)}s`);
      }
      ffmpeg.stdin.end();
      const [code] = await ended;
      if (code !== 0) throw new Error(`FFmpeg exited with status ${code}`);
      renameSync(temporary, output);
    } finally {
      if (ffmpeg.exitCode === null) ffmpeg.kill();
      await ended.catch(() => {});
      rmSync(temporary, { force: true });
    }
  }
} finally {
  await browser.close();
}

