// Copies of a paper's files, kept without Git: the paper may be in the author's own repository, and Git may not be installed.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { LostChanges, Project } from "../../model.ts";
import { makeFolder, newId, writeAtomic } from "../disk.ts";
import { UserError } from "../errors.ts";
import type { Store } from "./store.ts";

const FOLDERS = ["library", "notes", "paper"];
const SKIP = new Set([".git", "node_modules", ".DS_Store"]);
const MAX_COPY = 50_000_000;
// Two edits this close together can leave a file with the same times, so its hash is not kept yet.
const CLOCK_STEP = 2000;

type Manifest = Record<string, string>;
interface Snapshot {
  files: Manifest;
  big: string[];
  project: string;
}

type SavedProject = Pick<Project, "answers" | "decisions" | "proposals">;

const hashOf = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Puts `source` at `target`, or removes `target` when there is no source. */
function replace(target: string, source: string) {
  if (!existsSync(source)) return rmSync(target, { force: true });
  makeFolder(dirname(target));
  renameSync(source, target);
}

/** Leaves out the files that either side could not keep. */
function differing(a: Pick<Snapshot, "files" | "big">, b: Pick<Snapshot, "files" | "big">) {
  return [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])]
    .filter((n) => a.files[n] !== b.files[n] && !a.big.includes(n) && !b.big.includes(n))
    .sort();
}

export class History {
  private readonly store: Store;
  private hashes = new Map<string, { stamp: string; hash: string }>();
  constructor(store: Store) {
    this.store = store;
  }

  private dir(projectId: string) {
    return join(this.store.home, "history", projectId);
  }

  private scan(projectId: string) {
    const root = this.store.dir(projectId);
    const files: Manifest = {};
    const big: string[] = [];
    const walk = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (SKIP.has(entry.name) || entry.name.endsWith(".uploading")) continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile()) {
          const s = lstatSync(path);
          const name = relative(root, path).split(sep).join("/");
          if (s.size > MAX_COPY) {
            big.push(name);
            continue;
          }
          const stamp = `${s.size}:${s.mtimeMs}:${s.ctimeMs}:${s.ino}`;
          const known = this.hashes.get(path);
          const hash = known?.stamp === stamp ? known.hash : hashOf(path);
          if (Date.now() - s.ctimeMs > CLOCK_STEP) this.hashes.set(path, { stamp, hash });
          files[name] = hash;
        }
      }
    };
    for (const folder of FOLDERS)
      if (lstatSync(join(root, folder), { throwIfNoEntry: false })?.isDirectory()) walk(join(root, folder));
    return { root, files, big };
  }

  private object(projectId: string, hash: string) {
    return join(this.dir(projectId), "files", hash.slice(0, 2), hash);
  }

  /** False when the file changed while it was copied. */
  private keep(projectId: string, path: string, hash: string) {
    const target = this.object(projectId, hash);
    const partial = `${target}.${newId()}`;
    makeFolder(dirname(target));
    copyFileSync(path, partial);
    const isSame = hashOf(partial) === hash;
    if (isSame) renameSync(partial, target);
    else rmSync(partial);
    return isSame;
  }

  take(projectId: string): string {
    const { root, files, big } = this.scan(projectId);
    for (const [name, hash] of Object.entries(files)) {
      if (existsSync(this.object(projectId, hash)) || this.keep(projectId, join(root, name), hash)) continue;
      delete files[name];
      big.push(name);
    }
    const { answers, decisions, proposals } = this.store.get(projectId);
    const body = JSON.stringify({
      files,
      big,
      project: JSON.stringify({ answers, decisions, proposals }),
    } satisfies Snapshot);
    const id = createHash("sha256").update(body).digest("hex").slice(0, 24);
    const path = join(this.dir(projectId), `${id}.json`);
    if (!existsSync(path)) writeAtomic(path, body);
    return id;
  }

  private read(projectId: string, id: string) {
    const { project, ...files } = JSON.parse(readFileSync(join(this.dir(projectId), `${id}.json`), "utf8")) as Snapshot;
    return { ...files, project: JSON.parse(project) as SavedProject };
  }
  has(projectId: string, id: string | undefined): id is string {
    return Boolean(id && /^[0-9a-f]{24}$/.test(id) && existsSync(join(this.dir(projectId), `${id}.json`)));
  }

  private compare(projectId: string, id: string, current: string) {
    const then = this.read(projectId, id);
    const old = then.project;
    const now = this.store.get(projectId);
    const answers = [...new Set([...Object.keys(old.answers), ...Object.keys(now.answers)])].filter(
      (q) => (old.answers[q]?.text ?? "") !== (now.answers[q]?.text ?? ""),
    );
    return {
      files: differing(then, this.read(projectId, current)),
      answers,
      decisions: !isDeepStrictEqual(old.decisions, now.decisions),
      proposals: now.proposals.filter((p) => !old.proposals.some((x) => isDeepStrictEqual(x, p))),
      unsaved: then.big,
    };
  }

  /**
   * What going from `current`, a snapshot of now, to `target` would discard of the changes since `since`, or of all.
   * Suggestions of the turns in `removed` go with those turns, so they do not count.
   */
  lost(
    projectId: string,
    since: string | undefined,
    target: string,
    current: string,
    removed = new Set<string>(),
  ): LostChanges | undefined {
    const undone = this.compare(projectId, target, current);
    const later = this.has(projectId, since) ? this.compare(projectId, since, current) : undone;
    const files = undone.files.filter((n) => later.files.includes(n) || later.unsaved.includes(n));
    const answers = undone.answers.filter((q) => later.answers.includes(q));
    const decisions = undone.decisions && later.decisions;
    const suggestions = undone.proposals.filter((p) => later.proposals.includes(p) && !removed.has(p.turn)).length;
    if (!files.length && !answers.length && !decisions && !suggestions) return undefined;
    return { files, answers, decisions, suggestions, state: current };
  }

  private checkTarget(root: string, name: string) {
    const parts = name.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const s = lstatSync(join(root, ...parts.slice(0, i)), { throwIfNoEntry: false });
      if (!s) return;
      if (i < parts.length ? !s.isDirectory() : !s.isFile())
        throw new UserError(
          `${parts.slice(0, i).join("/")} is now a link or another kind of file, so the files cannot go back. Move it away, or go back and keep the changes.`,
        );
    }
  }

  /** Replaces only what `current`, a snapshot of now, has. What another program saves in the meantime stays. */
  restore(projectId: string, id: string, current: string) {
    const then = this.read(projectId, id);
    const now = this.read(projectId, current);
    const root = this.store.dir(projectId);
    const names = differing(then, now);
    for (const name of names) this.checkTarget(root, name);

    const staged = join(root, `.restore-${newId()}`);
    const project = this.store.get(projectId);
    const before = structuredClone(project);
    const putBack: (() => void)[] = [];
    makeFolder(staged);
    try {
      const files = names.map((name, i) => {
        const hash = then.files[name];
        const target = join(root, name);
        const old = join(staged, `${i}.old`);
        const next = join(staged, `${i}.new`);
        if (existsSync(target)) {
          copyFileSync(target, old);
          this.repair(projectId, old);
        }
        if (hash) this.copyObject(projectId, hash, next, name);
        return { name, target, old, next };
      });
      for (const { name, target, old, next } of files) {
        if ((existsSync(target) ? hashOf(target) : undefined) !== now.files[name])
          throw new UserError(`${name} just changed, so nothing went back. Try again.`);
        replace(target, next);
        putBack.push(() => replace(target, old));
      }
      putBack.push(() => this.store.save(Object.assign(project, before)));
      Object.assign(project, then.project);
      this.store.save(
        project,
        "The author went back to an earlier version. Files in paper/, notes/ and library/, the answers and the decisions may differ from what you remember. Read STORY.md again, and read a file again before you use it.",
      );
    } catch (error) {
      const failed = putBack.filter((undo) => {
        try {
          undo();
          return false;
        } catch {
          return true;
        }
      });
      if (failed.length)
        throw new UserError(`The files could not all be put back. Copies of your latest versions are in ${staged}`);
      rmSync(staged, { recursive: true, force: true });
      throw error;
    }
    rmSync(staged, { recursive: true, force: true });
  }

  /** The version about to be replaced may have a damaged saved copy, and undo needs a good one. */
  private repair(projectId: string, path: string) {
    const hash = hashOf(path);
    const object = this.object(projectId, hash);
    if (existsSync(object) && hashOf(object) !== hash) this.keep(projectId, path, hash);
  }

  private copyObject(projectId: string, hash: string, target: string, name: string) {
    const object = this.object(projectId, hash);
    if (existsSync(object)) {
      copyFileSync(object, target);
      if (hashOf(target) === hash) return;
    }
    throw new UserError(
      `The saved copy of ${name} is missing or damaged, so nothing was changed. You can still go back to the chat alone.`,
    );
  }
}
