// Snapshot all ClipDen Liquid Glass cards & brand decals from src/film.html?tex=1 -> tex/<name>.png (3x transparent).
import puppeteer from "puppeteer-core";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

const CHROME = process.env.CHROME_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
mkdirSync("tex", { recursive: true });

const b = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--allow-file-access-from-files", "--force-color-profile=srgb", "--font-render-hinting=none"],
});
const p = await b.newPage();
await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 3 });
await p.goto("file://" + resolve("src/film.html") + "?tex=1", { waitUntil: "load" });

const only = process.argv.slice(2);
for (const n of await p.evaluate(() => window.TEXNAMES)) {
  if (only.length && !only.includes(n)) continue;
  await p.evaluate(n => window.setTex(n), n);
  const h = await p.evaluateHandle(() => document.querySelector("#stage > div:last-child").firstElementChild);
  await h.asElement().screenshot({ path: `tex/${n}.png`, omitBackground: true });
  console.log("ok", n);
}
await b.close();
process.exit(0);
