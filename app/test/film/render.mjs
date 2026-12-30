// Run from app/: npm run film
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const app = resolve(import.meta.dirname, "../..");
const media = resolve(process.env.RPP_FILM_OUTPUT ?? join(app, "../site/media"));
const work = mkdtempSync(join(tmpdir(), "rpp-main-film-"));
const capture = join(work, "capture");

function run(program, args, env = process.env) {
  execFileSync(program, args, { cwd: app, env, stdio: "inherit" });
}

try {
  mkdirSync(media, { recursive: true });
  const stage = mkdtempSync(join(media, ".main-film-"));
  try {
    run(process.execPath, ["test/film.ts"], {
      ...process.env,
      RPP_FILM_DURATIONS: "captions",
      RPP_FILM_GEOMETRY_ONLY: "1",
      RPP_FILM_GEOMETRY: capture,
      RPP_FILM_OUTPUT: stage,
    });
    const files = ["film.vtt"];
    for (const theme of ["light", "dark"]) {
      run("python3", ["test/film/compose.py", capture, stage, theme]);
      const film = `film-${theme}.mp4`;
      const poster = `poster-${theme}.webp`;
      const openingFrame = join(work, "opening-frame.png");
      run("ffmpeg", ["-v", "error", "-y", "-nostdin", "-i", join(stage, film), "-frames:v", "1", openingFrame]);
      run("python3", [
        "-c",
        "from PIL import Image; import sys; Image.open(sys.argv[1]).save(sys.argv[2], lossless=True)",
        openingFrame,
        join(stage, poster),
      ]);
      files.push(film, poster);
    }
    for (const name of files) renameSync(join(stage, name), join(media, name));
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
