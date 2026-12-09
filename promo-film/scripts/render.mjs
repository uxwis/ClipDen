// Render src/film.html via headless Edge + FFmpeg 4x subframe motion blur.
// Usage:
//   node scripts/render.mjs src/film.html stills out/stills 1.5 5.0 10.0
//   node scripts/render.mjs src/film.html video out/master.mp4 [fps=60] [from=0] [to=DURATION] [subframes=4]
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";

const [page_, mode, out, ...rest] = process.argv.slice(2);
const CHROME = process.env.CHROME_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    "--force-color-profile=srgb",
    "--hide-scrollbars",
    "--font-render-hinting=none",
    "--allow-file-access-from-files",
    "--disable-gpu-vsync",
  ],
  protocolTimeout: 600_000,
});

const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
page.on("console", m => console.log("[page]", m.text()));
page.on("pageerror", e => console.error("[page error]", e.message));

const query = [process.env.FILM_LANG && `lang=${process.env.FILM_LANG}`, process.env.FILM_QUERY].filter(Boolean).join("&");
await page.goto("file://" + resolve(page_) + (query ? "?" + query : ""), { waitUntil: "load" });
await page.evaluate(async () => { await (window.READY ?? document.fonts.ready); });

if (mode === "stills") {
  mkdirSync(out, { recursive: true });
  for (const t of rest.map(Number)) {
    await page.evaluate(t => window.render(t), t);
    await page.screenshot({ path: `${out}/t${t.toFixed(2).padStart(6, "0")}.png` });
    console.log("still", t);
  }
} else {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const fps = Number(rest[0] ?? 60);
  const from = Number(rest[1] ?? 0);
  const to = Number(rest[2] ?? (await page.evaluate(() => window.DURATION)));
  const sub = Number(rest[3] ?? 4);
  const vf = sub > 1 ? ["-vf", `tmix=frames=${sub},select='not(mod(n+1\\,${sub}))',setpts=N/(${fps}*TB)`] : [];
  const ff = spawn("ffmpeg", [
    "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps * sub), "-i", "-",
    ...vf, "-r", String(fps),
    "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out,
  ], { stdio: ["pipe", "inherit", "inherit"] });

  const frames = Math.round((to - from) * fps);
  const started = Date.now();
  const shutter = 0.5 / fps;
  for (let i = 0; i < frames; i++) {
    for (let k = 0; k < sub; k++) {
      const t = from + i / fps + (sub > 1 ? (k / (sub - 1) - 0.5) * shutter : 0);
      await page.evaluate((t, tc) => { window.__TC = tc; return window.render(t); }, Math.max(0, t), from + i / fps);
      const buf = await page.screenshot({ type: "jpeg", quality: 97, optimizeForSpeed: true });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once("drain", r));
    }
    if (i % 180 === 0) console.log(`frame ${i}/${frames} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on("close", r));
  console.log("video done:", out);
}

await Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))]);
process.exit(0);
