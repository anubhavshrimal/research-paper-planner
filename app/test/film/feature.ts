import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";
import { createApp } from "../../server/http/app.ts";
import type { Store } from "../../server/paper/store.ts";
import { ConfirmedStore, Fake } from "../helpers.ts";
import { daytimeZone } from "./daytime.ts";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Target = Locator | Point;
type Camera = { viewport: Size; crop: Size; output?: Size };
type Frame = {
  src: string;
  at: number;
  seconds: number;
  origin: Point;
  pointer: Point;
  click: boolean;
  poster: boolean;
  dissolve?: boolean;
};
type FeatureContext = {
  page: Page;
  store: Store;
  paperId: string;
  threadId: string;
  agent: Fake;
  shot: FeatureShot;
};
type Feature = {
  id: string;
  title: string;
  track: string;
  crispTable?: boolean;
  harnesses?(store: Store, agent: Fake): Fake[];
  camera: Camera;
  record(ctx: FeatureContext): Promise<void>;
};
type Options = { focus?: Target; click?: boolean; poster?: boolean };
class FeatureAgent extends Fake {
  override readonly name = "Claude Code";
  override async check() {
    return { version: "demo", models: [] };
  }
}
export async function middle(target: Target): Promise<Point> {
  if ("x" in target) return target;
  const b = await target.boundingBox();
  if (!b) throw Error(`Cannot frame ${target}`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
class FeatureShot {
  readonly frames: Frame[] = [];
  private page: Page;
  private camera: Camera;
  constructor(page: Page, camera: Camera) {
    this.page = page;
    this.camera = camera;
  }
  loop(seconds: number) {
    const first = this.frames[0];
    if (!first) throw Error("Capture the opening before ending the loop.");
    const at = this.frames.reduce((total, frame) => total + frame.seconds, 0);
    this.frames.push({ ...first, at, seconds, click: false, poster: false, dissolve: true });
  }
  async frame(seconds: number, pointer: Target, options: Options = {}) {
    const { viewport, crop } = this.camera,
      p = await middle(pointer);
    const focus = options.focus ? await middle(options.focus) : { x: viewport.width / 2, y: viewport.height / 2 };
    const origin = {
      x: Math.min(viewport.width - crop.width, Math.max(0, focus.x - crop.width / 2)),
      y: Math.min(viewport.height - crop.height, Math.max(0, focus.y - crop.height / 2)),
    };
    await this.page.evaluate(() => {
      const values = [
        // biome-ignore lint/performance/useDomNodeTextContent: only rendered labels appear in the footage.
        document.body.innerText,
        ...Array.from(document.querySelectorAll<HTMLInputElement>("input,textarea,select"))
          .filter((e) => e.checkVisibility())
          .map((e) => e.value),
      ];
      if (values.some((v) => /\bglobal\b|openai[./]gpt|\bgpt-5\b|\/tmp\/|\/home\//i.test(v)))
        throw Error("A filmed label contains a private path or model name.");
    });
    const png = await this.page.screenshot({ animations: "disabled", caret: "hide" });
    const at = this.frames.reduce((s, f) => s + f.seconds, 0);
    this.frames.push({
      src: `data:image/png;base64,${png.toString("base64")}`,
      at,
      seconds,
      origin,
      pointer: p,
      click: !!options.click,
      poster: !!options.poster,
    });
  }
}
async function encode(page: Page, frames: Frame[], camera: Camera, path: string, crispTable = false) {
  const { crop, output } = camera;
  const fps = 24,
    duration = frames.reduce((s, f) => s + f.seconds, 0),
    end = frames.at(-1);
  if (!end || duration < 5 || duration > 10.01) throw Error(`A feature must run 5–10 seconds (got ${duration}).`);
  await page.setViewportSize(crop);
  await page.setContent("<canvas></canvas>");
  await page.evaluate(
    async ({ frames, crop }) => {
      const canvas = document.querySelector("canvas")!;
      canvas.width = crop.width * 2;
      canvas.height = crop.height * 2;
      const ctx = canvas.getContext("2d")!;
      const images = await Promise.all(
        frames.map(async (f) => {
          const img = new Image();
          img.src = f.src;
          await img.decode();
          return img;
        }),
      );
      Object.assign(window, {
        paint(t: number) {
          const i = frames.findLastIndex((f) => f.at <= t + 1e-7),
            f = frames[i]!,
            prev = frames[Math.max(0, i - 1)]!;
          const elapsed = t - f.at,
            u = Math.max(0, Math.min(1, elapsed / Math.min(0.43, f.seconds * 0.6))),
            k = u * u * (3 - 2 * u);
          const mix = (a: number, b: number) => a + (b - a) * k;
          const x = mix(prev.origin.x, f.origin.x),
            y = mix(prev.origin.y, f.origin.y);
          ctx.setTransform(2, 0, 0, 2, 0, 0);
          if (f.dissolve && i > 0) {
            ctx.drawImage(
              images[i - 1]!,
              prev.origin.x * 2,
              prev.origin.y * 2,
              crop.width * 2,
              crop.height * 2,
              0,
              0,
              crop.width,
              crop.height,
            );
            ctx.globalAlpha = k;
          }
          ctx.drawImage(images[i]!, x * 2, y * 2, crop.width * 2, crop.height * 2, 0, 0, crop.width, crop.height);
          ctx.globalAlpha = 1;
          ctx.translate(mix(prev.pointer.x, f.pointer.x) - x, mix(prev.pointer.y, f.pointer.y) - y);
          const dt = elapsed - (f.seconds - 0.2);
          if (f.click && dt >= 0 && dt < 0.2) {
            ctx.beginPath();
            ctx.arc(0, 0, 3 + dt * 55, 0, 2 * Math.PI);
            ctx.strokeStyle = `rgba(197,100,58,${1 - dt / 0.2})`;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(1, 17);
          ctx.lineTo(5, 13);
          ctx.lineTo(9, 20);
          ctx.lineTo(12, 18);
          ctx.lineTo(8, 11);
          ctx.lineTo(15, 10);
          ctx.closePath();
          ctx.fillStyle = "#242321";
          ctx.strokeStyle = "white";
          ctx.lineWidth = 1.55;
          ctx.fill();
          ctx.stroke();
        },
      });
    },
    { frames, crop },
  );
  const canvas = page.locator("canvas");
  const paint = (time: number) => page.evaluate((t) => Reflect.get(window, "paint")(t), time);
  const dimensions = output
    ? [output.width, output.height].join(":")
    : [crop.width, crop.height].map((v) => Math.round(v * 0.75) * 2).join(":");
  const encoder = spawn(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-framerate",
      String(fps),
      "-i",
      "-",
      "-an",
      "-vf",
      `scale=${dimensions}:flags=lanczos`,
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-preset",
      crispTable ? "slow" : "fast",
      "-crf",
      crispTable ? "16" : "22",
      "-maxrate",
      crispTable ? "1150k" : "260k",
      "-bufsize",
      crispTable ? "700k" : "240k",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      `${path}.mp4`,
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  const done = once(encoder, "close");
  try {
    for (let n = 0; n < Math.round(duration * fps); n++) {
      await paint(n / fps);
      const data = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL("image/png").split(",")[1]!);
      if (!encoder.stdin.write(Buffer.from(data, "base64"))) await once(encoder.stdin, "drain");
    }
  } finally {
    encoder.stdin.end();
  }
  const [code] = await done;
  if (code !== 0) throw Error(`FFmpeg exited with ${code}`);
  const poster = frames.find((f) => f.poster) ?? frames[0]!;
  await paint(poster.at + poster.seconds * 0.7);
  const src = await canvas.evaluate((el, size) => {
    let image = el as HTMLCanvasElement;
    if (size) {
      const poster = document.createElement("canvas");
      poster.width = size.width;
      poster.height = size.height;
      const ctx = poster.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, size.width, size.height);
      image = poster;
    }
    return image.toDataURL("image/webp", 0.86).split(",")[1]!;
  }, output);
  writeFileSync(`${path}.webp`, Buffer.from(src, "base64"));
}

export async function runFeature(feature: Feature) {
  const work = mkdtempSync(join(tmpdir(), `rpp-clip-${feature.id}-`));
  process.env.RPP_HOME = work;
  process.env.PORT = "0";
  const output = join(import.meta.dirname, "../../../site/media/clips");
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  try {
    const camera = feature.camera;
    for (const theme of ["light", "dark"] as const) {
      const filename = `${feature.id}-${theme}`;
      const store = new ConfirmedStore(join(work, filename));
      const agent = new FeatureAgent("claude");
      const app = createApp({ store, harnesses: feature.harnesses?.(store, agent) ?? [agent] });
      const context = await browser.newContext({
        viewport: camera.viewport,
        deviceScaleFactor: 2,
        colorScheme: theme,
        timezoneId: daytimeZone(),
      });
      try {
        const paper = store.addExample(),
          thread = app.room.threads.create(paper.id, feature.title),
          port = await app.listen(0);
        const page = await context.newPage();
        page.setDefaultTimeout(9000);
        await page.goto(`http://127.0.0.1:${port}/?key=${app.key}#/${paper.id}/room/${thread.id}`);
        const shot = new FeatureShot(page, camera);
        console.log(filename);
        await feature.record({ page, store, paperId: paper.id, threadId: thread.id, agent, shot });
        const src = join(work, filename);
        await encode(await context.newPage(), shot.frames, camera, src, feature.crispTable);
        for (const ext of [".mp4", ".webp"]) copyFileSync(src + ext, join(output, filename + ext));
      } finally {
        await context.close();
        await app.close();
      }
    }
    writeFileSync(join(output, `${feature.id}.vtt`), feature.track);
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
}
