import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const film = JSON.parse(readFileSync(join(root, "film.json"), "utf8"));
const duration = 60 / film.bpm * film.beatsPerShot;
const samples = Number(process.env.SUBFRAMES || 4);
const concurrent = Number(process.env.FILM_JOBS || 2);
const waitSeconds = Number(process.env.PLATE_WAIT_SECS || 0);
if (!Number.isInteger(concurrent) || concurrent < 1 || concurrent > film.shots.length) {
  throw new Error("FILM_JOBS must be between 1 and the number of shots.");
}
const output = resolve(process.argv[2] || join(root, "out", "ClipDen-Silver-Helix-1080p60.mp4"));
const chunks = join(root, "out", "chunks");
const audio = join(root, "out", "score.wav");
mkdirSync(chunks, { recursive: true });

function run(command, args) {
  return new Promise((resolve, reject) => {
    const task = spawn(command, args, { cwd: root, stdio: "inherit" });
    task.once("error", reject);
    task.once("close", code => code === 0 ? resolve() : reject(new Error(`${command} exited with status ${code}`)));
  });
}

const files = film.shots.map(shot => `${shot}.mp4`);
const lastIndex = String(Math.round(duration * film.fps) - 1).padStart(4, "0");
async function waitForPlate(shot) {
  const last = join(root, "assets", "frames", shot, `${lastIndex}.jpg`);
  if (existsSync(last)) return;
  const deadline = Date.now() + waitSeconds * 1000;
  if (waitSeconds > 0) console.log(`Waiting for Blender to finish ${shot}`);
  while (Date.now() < deadline) {
    await delay(2000);
    if (existsSync(last)) return;
  }
  throw new Error(`Missing 3D plates for ${shot}. Run npm run plates -- ${shot} first.`);
}
let next = 0;
await Promise.all([
  run(process.env.PYTHON_PATH || "python", ["scripts/score.py", audio]),
  ...Array.from({ length: concurrent }, async () => {
    while (next < film.shots.length) {
      const index = next++;
      await waitForPlate(film.shots[index]);
      await run(process.execPath, ["scripts/render.mjs", "video", join(chunks, files[index]),
        String(film.fps), String(index * duration), String((index + 1) * duration), String(samples)]);
    }
  }),
]);
const concat = join(chunks, "list.txt");
writeFileSync(concat, files.map(file => `file '${file}'`).join("\n") + "\n");
await run(process.env.FFMPEG_PATH || "ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concat,
  "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k",
  "-movflags", "+faststart", output]);
console.log(output);

