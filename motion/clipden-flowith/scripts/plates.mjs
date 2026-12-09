import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const film = JSON.parse(readFileSync(join(root, "film.json"), "utf8"));
const shots = process.argv.slice(2);
for (const shot of shots) {
  if (!film.shots.includes(shot)) throw new Error(`Unknown shot: ${shot}`);
}
const settings = { size: process.env.PLATE_SIZE || "960x540", samples: process.env.SAMPLES || "6", fps: film.fps };
const localBlender = "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe";
const executable = process.env.BLENDER_PATH || (existsSync(localBlender) ? localBlender : "blender");
for (const shot of shots.length ? shots : film.shots) {
  const folder = join(root, "assets", "frames", shot);
  mkdirSync(folder, { recursive: true });
  const manifest = join(folder, "settings.json");
  const raw = JSON.stringify(settings);
  if (existsSync(manifest) && readFileSync(manifest, "utf8") !== raw) {
    throw new Error(`Plate settings changed. Move the previous ${folder} aside before rerendering.`);
  }
  writeFileSync(manifest, raw);
  console.log(`Rendering ${shot} at ${settings.size}, ${settings.fps} fps`);
  await new Promise((resolve, reject) => {
    const run = spawn(executable, ["-b", "-noaudio", "--factory-startup", "--python-exit-code", "1", "-P",
      join(root, "blender", "clipden.py"), "--", shot, folder, "--size", settings.size, "--samples", settings.samples,
      "--fps", String(settings.fps), "--device", process.env.PLATE_DEVICE || "AUTO"], { stdio: "inherit" });
    run.once("error", reject);
    run.once("close", code => code === 0 ? resolve() : reject(new Error(`Blender exited with status ${code} on ${shot}`)));
  });
}
