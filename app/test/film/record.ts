import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { captureSubjects, checkCaptionPlan, type GeometryFrame, type Rectangle, type Subject } from "./geometry.ts";
import { SHOTS, type ShotId } from "./shots.ts";

export const screen = { width: 1440, height: 900 };
const media = process.env.RPP_FILM_OUTPUT ?? join(import.meta.dirname, "../../../site/media");
const fps = 24;
// Shot durations include time to read each caption.
const captionSeconds: Record<ShotId, number> = {
  "01-questions": 5.5,
  "02-advisors": 7,
  "03-answer": 6,
  "04-model": 6,
  "05-draft": 6.5,
  "06-pdf": 12.5,
  "07-review": 7,
  "08-team": 9,
};
type Point = { x: number; y: number };
type Move = { start: number; end: number; from: Point; to: Point };

function encode(args: string[]) {
  return execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-filter_complex_threads", "1", ...args]);
}
const file = (path: string) => `file '${path.replaceAll("'", "'\\''")}'`;

function coordinate(moves: Move[], axis: "x" | "y", start: Point, scale: number) {
  let result = String(start[axis]);
  for (const move of moves) {
    const t0 = (move.start * scale).toFixed(4),
      t1 = (move.end * scale).toFixed(4);
    const ease = `(1-cos(PI*clip((t-${t0})/(${t1}-${t0}),0,1)))/2`;
    result = `if(lt(t,${t0}),${result},${move.from[axis]}+(${move.to[axis] - move.from[axis]})*${ease})`;
  }
  return result;
}

export class Recorder {
  private page: Page;
  private slate: Page;
  private folder: string;
  private theme: string;
  private frames: { path: string; duration: number; subjects: Subject[] }[] = [];
  private readonly geometry: GeometryFrame[] = [];
  private shot: ShotId = "01-questions";
  private openingSubjects: Subject[] = [];
  private readonly geometryDir = process.env.RPP_FILM_GEOMETRY;
  private readonly geometryOnly = process.env.RPP_FILM_GEOMETRY_ONLY === "1";
  private action?: Subject;
  private point: Point = { x: 790, y: 640 };
  private startPoint = this.point;
  private moves: Move[] = [];
  private time = 0;
  private posterTime = 0;
  private subject?: Point;
  private readonly outputs: string[] = [];
  private pointerPath: string;
  private pressedPath: string;
  private presses: number[] = [];
  private number = 0;
  private opening?: string;
  private looping = false;
  private active = true;
  private readonly firstShot: number;

  constructor(page: Page, slate: Page, folder: string, theme: string, firstShot: number) {
    this.firstShot = firstShot;
    this.page = page;
    this.slate = slate;
    if (this.geometryOnly && !this.geometryDir) throw new Error("Set RPP_FILM_GEOMETRY to a capture directory.");
    if (this.geometryDir && firstShot !== 0)
      throw new Error("Geometry needs the complete sequence from its first frame.");
    this.folder = this.geometryDir ? join(this.geometryDir, "capture", theme) : folder;
    mkdirSync(this.folder, { recursive: true });
    this.theme = theme;
    this.pointerPath = join(this.folder, `pointer-${theme}.png`);
    this.pressedPath = join(this.folder, `press-${theme}.png`);
    if (!this.geometryOnly) mkdirSync(join(media, "clips"), { recursive: true });
  }

  async ready() {
    await this.slate.setViewportSize({ width: 32, height: 36 });
    await this.slate.setContent(
      `<style>html,body{margin:0;background:transparent}i{position:absolute;top:0;left:0;width:22px;height:28px;filter:drop-shadow(0 1px 1px #1118)}i::before,i::after{content:"";position:absolute;inset:0;clip-path:polygon(0 0,2% 88%,32% 68%,53% 100%,72% 89%,50% 59%,91% 55%);background:white}i::after{inset:3px;background:#202120}</style><i></i>`,
    );
    await this.slate.screenshot({ path: this.pointerPath, omitBackground: true, scale: "device" });
    await this.slate.setViewportSize({ width: 48, height: 48 });
    await this.slate.setContent(
      "<style>html,body{margin:0;background:transparent}i{position:absolute;inset:5px;border-radius:50%;border:2px solid #ad644d;box-shadow:0 0 0 1px #fff9}</style><i></i>",
    );
    await this.slate.screenshot({ path: this.pressedPath, omitBackground: true, scale: "device" });
  }

  async hold(seconds: number) {
    if (!this.active) return;
    await this.page.evaluate(() => {
      const labels = [
        // biome-ignore lint/performance/useDomNodeTextContent: only text visible in the film is relevant.
        document.body.innerText,
        ...Array.from(document.querySelectorAll("input,textarea,select"), (el) => {
          if (!el.checkVisibility()) return "";
          return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
            ? el.value
            : "";
        }),
      ];
      if (labels.some((label) => /\bglobal\b|openai[./]gpt|\bgpt-5\b/i.test(label)))
        throw new Error("A recorded control contains a provider-specific or obsolete model label.");
    });
    const path = join(this.folder, `frame-${this.theme}-${++this.number}.png`);
    const subjects = this.geometryDir ? await this.page.evaluate(captureSubjects, this.shot) : [];
    if (this.action) subjects.push(this.action);
    await this.page.screenshot({
      path,
      scale: "device",
      caret: "hide",
      animations: "disabled",
      style:
        ".at-files .head code{font-size:0}.at-files .head code::after{content:'[paper folder]';font:13px monospace}",
    });
    if (!this.opening) {
      this.opening = path;
      this.openingSubjects = subjects;
    }
    this.frames.push({
      path: this.looping ? this.opening : path,
      duration: seconds,
      subjects: this.looping ? this.openingSubjects : subjects,
    });
    this.time += seconds;
  }

  async click(target: Locator) {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error(`Cannot click ${target}`);
    this.action = {
      ...box,
      id: "action",
      text: (await target.getAttribute("aria-label")) ?? (await target.textContent())?.trim() ?? "",
      complete: true,
    };
    const to = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const duration = Math.max(0.24, Math.min(0.63, Math.hypot(to.x - this.point.x, to.y - this.point.y) / 1500));
    this.moves.push({ from: this.point, to, start: this.time, end: this.time + duration });
    await this.hold(duration);
    await this.page.mouse.move(to.x, to.y, { steps: 12 });
    this.point = to;
    await this.page.mouse.down();
    this.presses.push(this.time);
    await this.hold(0.12);
    await this.page.mouse.up();
    this.action = undefined;
  }

  async pointAt(to: Point, seconds = 0.65) {
    this.moves.push({ from: this.point, to, start: this.time, end: this.time + seconds });
    await this.hold(seconds);
    await this.page.mouse.move(to.x, to.y);
    this.point = to;
  }

  async parkBeside(target: Locator, side: "above-left" | "right") {
    const box = await target.boundingBox();
    if (!box) throw new Error("The reply is missing");
    const to = {
      x: side === "above-left" ? box.x + 36 : Math.min(screen.width - 36, Math.round(box.x + box.width) + 8),
      y: Math.max(30, side === "above-left" ? box.y - 68 : Math.round(box.y + box.height / 2)),
    };
    await this.pointAt(to);
  }

  async type(box: Locator, message: string) {
    await this.click(box);
    for (const token of message.match(/\S+\s*/g) ?? []) {
      await box.pressSequentially(token);
      await this.hold(Math.max(0.09, token.length * 0.026));
    }
  }

  async scroll(view: Locator, target: number, seconds: number) {
    const count = this.active ? Math.round(seconds * fps) : 1;
    const from = await view.evaluate((el) => el.scrollTop);
    for (let i = 1; i <= count; i++) {
      const fraction = (1 - Math.cos((Math.PI * i) / count)) / 2;
      await view.evaluate(
        (el, top) => {
          el.scrollTop = top;
        },
        from + (target - from) * fraction,
      );
      await this.hold(1 / fps);
    }
  }
  private dissolve(from: string, to: string, name: string, subjects: Subject[], seconds: number) {
    const steps = Math.round(seconds * fps);
    for (let i = 1; i <= steps; i++) {
      const path = join(this.folder, `${name}-${this.theme}-${i}.png`);
      const mix = (1 - Math.cos((Math.PI * i) / steps)) / 2;
      encode([
        "-i",
        from,
        "-i",
        to,
        "-filter_complex",
        `blend=all_mode=normal:all_opacity=${1 - mix}`,
        "-frames:v",
        "1",
        path,
      ]);
      this.frames.push({ path, duration: 1 / fps, subjects });
      this.time += 1 / fps;
    }
  }

  async appearance() {
    // Switch the browser’s system color preference.
    const original = this.frames.at(-1)?.path;
    await this.page.emulateMedia({ colorScheme: this.theme === "light" ? "dark" : "light" });
    await this.hold(1 / fps);
    if (original && this.active) {
      const current = this.frames.pop()!;
      this.time -= current.duration;
      this.dissolve(original, current.path, "theme", current.subjects, 0.5);
    }
  }

  loop() {
    const from = this.frames.at(-1)?.path;
    if (this.active && from && this.opening) {
      // End on the opening frame for a smooth loop.
      const duration = 0.625;
      const to = { x: 790, y: 640 };
      this.moves.push({ from: this.point, to, start: this.time, end: this.time + duration });
      this.dissolve(from, this.opening, "room", [], duration);
      this.point = to;
    }
    this.looping = true;
  }

  poster() {
    this.posterTime = this.time;
  }
  async focus(target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error("The camera subject is off screen");
    this.subject = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  }

  private getSubject() {
    return this.subject;
  }

  async scene(id: ShotId, act: () => Promise<void>) {
    const shot = SHOTS.find((s) => s.id === id)!;
    const seconds = process.env.RPP_FILM_DURATIONS === "captions" ? captionSeconds[id] : shot.seconds;
    console.log(this.theme, id);
    this.shot = id;
    this.time = 0;
    this.frames = [];
    this.moves = [];
    this.presses = [];
    this.startPoint = this.point;
    this.subject = undefined;
    this.posterTime = 0;
    this.active = !this.opening || SHOTS.indexOf(shot) >= this.firstShot;
    await this.hold(1);
    this.active = SHOTS.indexOf(shot) >= this.firstShot;
    await act();
    if (!this.active) {
      this.outputs.push(join(media, "clips", `${id}-${this.theme}`));
      return;
    }
    await this.hold(Math.max(1.15, seconds - this.time));
    const scale = seconds / this.time;
    if (this.geometryDir) this.collectGeometry(id, seconds, scale);
    if (this.geometryOnly) return;
    const prefix = join(media, "clips", `${id}-${this.theme}`);
    this.outputs.push(prefix);
    const list = join(this.folder, `${id}-${this.theme}.txt`);
    writeFileSync(
      list,
      [
        ...this.frames.map((f) => `${file(f.path)}\noption framerate 24\nduration ${(f.duration * scale).toFixed(5)}`),
        file(this.frames.at(-1)!.path),
        "option framerate 24",
      ].join("\n"),
    );
    const x = coordinate(this.moves, "x", this.startPoint, scale),
      y = coordinate(this.moves, "y", this.startPoint, scale);
    const active =
      this.presses.map((t) => `between(t,${(t * scale).toFixed(4)},${((t + 0.22) * scale).toFixed(4)})`).join("+") ||
      "0";
    const cursor = `[0:v]fps=24,tpad=stop_mode=clone:stop_duration=0.5[frames];[frames][2:v]overlay=x='2*(${x})-48':y='2*(${y})-48':enable='${active}'[ring];[ring][1:v]overlay=x='2*(${x})':y='2*(${y})'`;
    // Keep the full window visible for the first and last second of each shot.
    const subject = this.getSubject();
    const u = `clip(min((on/24-1)/.6,(${seconds}-1-on/24)/.6),0,1)`;
    const camera = subject
      ? `,zoompan=z='1+.14*(1-cos(PI*${u}))/2':x='clip(2*${subject.x}-iw/zoom/2,0,iw-iw/zoom)':y='clip(2*${subject.y}-ih/zoom/2,0,ih-ih/zoom)':d=1:s=1440x900:fps=24`
      : ",scale=1440:900:flags=lanczos";
    const graph = `${cursor}${camera},format=yuv420p[video]`;
    const staged = join(this.folder, `${id}-${this.theme}`);
    encode([
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      list,
      "-i",
      this.pointerPath,
      "-i",
      this.pressedPath,
      "-filter_complex",
      graph,
      "-map",
      "[video]",
      "-an",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-preset",
      "veryfast",
      "-crf",
      "19",
      "-maxrate",
      "670k",
      "-bufsize",
      "700k",
      "-frames:v",
      String(seconds * fps),
      "-movflags",
      "+faststart",
      `${staged}.mp4`,
    ]);
    const sample = Math.min(seconds - 0.3, this.posterTime ? this.posterTime * scale + 0.12 : seconds - 0.5);
    const png = encode([
      "-ss",
      String(sample),
      "-i",
      `${staged}.mp4`,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "-",
    ]);
    const webp = await this.slate.evaluate(
      async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d")!.drawImage(image, 0, 0);
        return canvas.toDataURL("image/webp", 0.94).split(",")[1]!;
      },
      `data:image/png;base64,${png.toString("base64")}`,
    );
    writeFileSync(`${staged}.webp`, Buffer.from(webp, "base64"));
    copyFileSync(`${staged}.mp4`, `${prefix}.mp4`);
    copyFileSync(`${staged}.webp`, `${prefix}.webp`);
  }

  private collectGeometry(shot: ShotId, seconds: number, scale: number) {
    const holdStarts: number[] = [];
    let duration = 0;
    for (const frame of this.frames) {
      holdStarts.push(Math.round(duration * fps));
      duration += frame.duration * scale;
    }
    let key = 0;
    for (let shotFrame = 0; shotFrame < seconds * fps; shotFrame++) {
      while (key + 1 < this.frames.length && (holdStarts[key + 1] ?? Infinity) <= shotFrame) key++;
      const hold = this.frames[key]!;
      const t = shotFrame / fps;
      let at = this.startPoint;
      for (const move of this.moves) {
        if (t < move.start * scale) break;
        const fraction = Math.min(1, (t / scale - move.start) / (move.end - move.start));
        const eased = (1 - Math.cos(Math.PI * fraction)) / 2;
        at = { x: move.from.x + (move.to.x - move.from.x) * eased, y: move.from.y + (move.to.y - move.from.y) * eased };
      }
      const u = Math.max(0, Math.min(1, (t - 1) / 0.6, (seconds - 1 - t) / 0.6));
      const zoom = this.subject ? 1 + (0.14 * (1 - Math.cos(Math.PI * u))) / 2 : 1;
      const width = screen.width / zoom,
        height = screen.height / zoom;
      const crop = {
        x: Math.max(0, Math.min(screen.width - width, (this.subject?.x ?? 0) - width / 2)),
        y: Math.max(0, Math.min(screen.height - height, (this.subject?.y ?? 0) - height / 2)),
        width,
        height,
      };
      const transform = <T extends Rectangle>(r: T) => ({
        ...r,
        x: (r.x - crop.x) * zoom,
        y: (r.y - crop.y) * zoom,
        width: r.width * zoom,
        height: r.height * zoom,
      });
      const pressed = this.presses.some((when) => t >= when * scale && t <= (when + 0.22) * scale);
      const cursor = pressed
        ? { x: at.x - 22, y: at.y - 22, width: 48, height: 53 }
        : { x: at.x - 2, y: at.y - 2, width: 28, height: 34 };
      this.geometry.push({
        frame: this.geometry.length,
        time: this.geometry.length / fps,
        shot,
        shotFrame,
        source: hold.path,
        crop,
        pointer: { x: (at.x - crop.x) * zoom, y: (at.y - crop.y) * zoom },
        cursor: transform(cursor),
        pressed,
        protected: hold.subjects.map(transform),
      });
    }
  }

  finish() {
    if (this.geometryDir) {
      writeFileSync(
        join(this.geometryDir, `geometry-${this.theme}.json`),
        JSON.stringify({ ...screen, fps, frames: this.geometry }),
      );
    }
    const captionPlans = process.env.RPP_FILM_CAPTION_PLANS;
    if (captionPlans) {
      if (!this.geometryDir) throw new Error("Set RPP_FILM_GEOMETRY when validating captions.");
      const path = join(captionPlans, `plan-${this.theme}.json`);
      checkCaptionPlan(this.geometry, JSON.parse(readFileSync(path, "utf8")));
    }
    if (this.geometryOnly) return;
    const list = join(this.folder, `sequence-${this.theme}.txt`);
    writeFileSync(list, this.outputs.map((path) => file(`${path}.mp4`)).join("\n"));
    encode([
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      list,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      join(media, `film-${this.theme}.mp4`),
    ]);
    copyFileSync(`${this.outputs[1]}.webp`, join(media, `poster-${this.theme}.webp`));
    console.log(`Ready: film-${this.theme}.mp4`);
  }
}
