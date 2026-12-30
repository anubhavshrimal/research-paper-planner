import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, join, posix } from "node:path";
import { z } from "zod";
import type { BuildResult, BuildState, FileEntry } from "../../model.ts";
import { BUILD_LOG, BUILT_PDF, LATEX_ENGINES } from "../../model.ts";
import { makeFolder, newId, now } from "../disk.ts";
import { StoppedError, UserError } from "../errors.ts";
import { spawnAgent, stopGroup } from "../harness/process.ts";
import { copyPaper, isLeftover } from "./copy.ts";
import type { Engine, Main } from "./latex.ts";
import { commandFor, findEngine, findMain, folderSeen, pagesIn, problemsIn, stopContainer } from "./latex.ts";
import type { Store } from "./store.ts";

const TIME_LIMIT = 180;
const DOWNLOAD_TIME_LIMIT = 900;
const RESULT_FILE = "build/result.json";
const NEW_RESULT = "build/result.new.json";
const MAX_LOG = 2_000_000;
export const NO_LATEX =
  "No LaTeX was found on this computer. The PDF tab shows how to get one. The author installs it, not an agent.";

const RESULT = z.object({
  at: z.string(),
  status: z.enum(["done", "failed", "stopped"]),
  engine: z.enum(LATEX_ENGINES).optional(),
  pages: z.number().optional(),
  problems: z.array(z.object({ text: z.string(), file: z.string().optional(), line: z.number().optional() })),
});
const SAVED = z.object({ last: RESULT, pdf: RESULT.extend({ sources: z.string() }).optional() });
type Saved = z.infer<typeof SAVED>;

interface Options {
  /** The one the author agreed to. Without it, the build finds one itself. */
  engine?: Engine;
  /** Tectonic gets missing packages from the internet. Only the author can allow that. */
  canDownload?: boolean;
  signal?: AbortSignal;
}

/** Builds each paper's PDF in a copy of its folder. The last good PDF stays until a newer build succeeds. */
export class Builds {
  private readonly store: Store;
  private readonly changed: (projectId: string) => void;
  private readonly timeLimit: number;
  private running = new Map<string, { stop: AbortController; done: Promise<BuildResult> }>();

  constructor(store: Store, changed: (projectId: string) => void, timeLimit = TIME_LIMIT) {
    this.store = store;
    this.changed = changed;
    this.timeLimit = timeLimit;
    rmSync(this.workFolder, { recursive: true, force: true });
  }

  private get workFolder() {
    return join(this.store.home, "builds");
  }

  isRunning(projectId: string) {
    return this.running.has(projectId);
  }

  private saved(projectId: string): Saved | undefined {
    try {
      const path = join(this.store.dir(projectId), RESULT_FILE);
      return SAVED.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      return undefined;
    }
  }

  private sources(files: FileEntry[]) {
    const names = new Set(files.map((f) => f.path));
    const isMade = (path: string) =>
      isLeftover(path) || (/\.pdf$/i.test(path) && names.has(path.replace(/\.pdf$/i, ".tex")));
    const sources = files.filter((f) => f.path.startsWith("paper/") && !isMade(f.path));
    return createHash("sha256").update(JSON.stringify(sources)).digest("hex");
  }

  recordExampleSources(projectId: string) {
    const saved = this.saved(projectId);
    if (!saved?.pdf) return;
    saved.pdf.sources = this.sources(this.store.files(projectId));
    this.store.write(projectId, RESULT_FILE, JSON.stringify(saved, null, 2));
  }

  state(projectId: string, files = this.store.files(projectId)): BuildState {
    const { last, pdf } = this.saved(projectId) ?? {};
    const hasPdf = files.some((f) => f.path === BUILT_PDF);
    return {
      isRunning: this.isRunning(projectId),
      ...(last ? { last } : {}),
      ...(pdf && hasPdf ? { pdf: { ...pdf, isOld: pdf.sources !== this.sources(files) } } : {}),
    };
  }

  start(projectId: string, options: Options = {}): Promise<BuildResult> {
    this.store.get(projectId);
    if (this.isRunning(projectId)) throw new UserError("The PDF of this paper is already being built.");
    const stop = new AbortController();
    const signal = options.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal;
    const done = this.build(projectId, signal, options).finally(() => {
      this.running.delete(projectId);
      this.changed(projectId);
    });
    this.running.set(projectId, { stop, done });
    this.changed(projectId);
    return done;
  }

  async startNext(projectId: string, options: Options = {}) {
    for (let now = this.running.get(projectId); now; now = this.running.get(projectId)) await now.done.catch(() => {});
    if (options.signal?.aborted) throw new StoppedError();
    return this.start(projectId, options);
  }

  stop(projectId: string) {
    this.running.get(projectId)?.stop.abort();
  }
  /** Ends when nothing of the builds is left, also not in Docker. */
  async stopAll() {
    const builds = [...this.running.values()];
    for (const { stop } of builds) stop.abort();
    await Promise.allSettled(builds.map((b) => b.done));
  }

  private async build(
    projectId: string,
    signal: AbortSignal,
    { engine: chosen, canDownload = false }: Options,
  ): Promise<BuildResult> {
    const at = now();
    const failed = (text: string): BuildResult => ({ at, status: "failed", problems: [{ text }] });
    try {
      const engine = chosen ?? (await findEngine());
      if (!engine) return failed(NO_LATEX);
      return await this.compile(projectId, engine, at, signal, canDownload);
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error);
      const result = failed((error as Error).message);
      this.save(projectId, result);
      return result;
    }
  }

  private async compile(projectId: string, engine: Engine, at: string, signal: AbortSignal, canDownload: boolean) {
    const paper = join(this.store.dir(projectId), "paper");
    const main = findMain(paper);
    const sources = this.sources(this.store.files(projectId));
    const pdf = main.path.replace(/tex$/, "pdf");
    makeFolder(this.workFolder);
    const folder = join(realpathSync(this.workFolder), newId());
    try {
      copyPaper(paper, folder, (path) => path === join(realpathSync(paper), pdf));
      const seconds = canDownload ? DOWNLOAD_TIME_LIMIT : this.timeLimit;
      const { log, code, isLate } = await this.run(engine, main, folder, seconds, canDownload, signal);
      const built = join(folder, pdf);
      const result: BuildResult = { at, engine: engine.id, status: "failed", problems: [] };
      if (signal.aborted) result.status = "stopped";
      else if (isLate)
        result.problems = [{ text: `The build passed the limit of ${seconds} seconds, so it was stopped.` }];
      else if (code === 0 && lstatSync(built, { throwIfNoEntry: false })?.isFile()) {
        const done: BuildResult = { ...result, status: "done", pages: pagesIn(log) };
        this.save(projectId, done, log, { path: built, sources });
        return done;
      } else {
        const seen = folderSeen(engine.id, folder);
        const isPaperFile = (path: string) => existsSync(join(paper, path));
        result.problems = problemsIn(log, seen, posix.join(seen, posix.dirname(main.path)), isPaperFile);
      }
      this.save(projectId, result, log);
      return result;
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  private async run(
    engine: Engine,
    main: Main,
    folder: string,
    seconds: number,
    canDownload: boolean,
    stopped: AbortSignal,
  ) {
    const container = `rpp-build-${basename(folder)}`;
    const { command, args, cwd, env } = commandFor(engine, { folder, main, container, seconds, canDownload });
    let log = "";
    const add = (text: string) => {
      log = (log + text).slice(-MAX_LOG);
    };
    const late = AbortSignal.timeout(seconds * 1000);
    const signal = AbortSignal.any([stopped, late]);
    if (stopped.aborted) return { log, code: null, isLate: false };
    const child = spawnAgent(command, args, { cwd, env, onStderr: add });
    child.stdout?.setEncoding("utf8").on("data", add);
    child.stdin?.end();
    let containerStopped: Promise<void> | undefined;
    const end = () => {
      stopGroup(child);
      if (engine.id === "docker") containerStopped = stopContainer(engine.path, container);
    };
    signal.addEventListener("abort", end, { once: true });
    const code = await new Promise<number | null>((resolve) => {
      child.once("error", (error) => {
        add(`error: ${error.message}`);
        resolve(null);
      });
      child.once("close", resolve);
    });
    signal.removeEventListener("abort", end);
    await containerStopped;
    const texLog = join(cwd, basename(main.path).replace(/tex$/, "log"));
    if (engine.id === "tectonic" && lstatSync(texLog, { throwIfNoEntry: false })?.isFile())
      add(`\n${readFileSync(texLog, "utf8")}`);
    return { log, code, isLate: late.aborted };
  }

  private save(projectId: string, last: BuildResult, log?: string, built?: { path: string; sources: string }) {
    const { store } = this;
    if (log !== undefined) store.write(projectId, BUILD_LOG, log);
    const pdf = built ? { ...last, sources: built.sources } : this.saved(projectId)?.pdf;
    const saved: Saved = { last, pdf };
    // Both files are complete before either takes its place, so the PDF and what is said about it stay together.
    store.write(projectId, NEW_RESULT, JSON.stringify(saved, null, 2));
    if (built) renameSync(built.path, store.writePath(projectId, BUILT_PDF));
    renameSync(store.writePath(projectId, NEW_RESULT), store.writePath(projectId, RESULT_FILE));
  }
}
