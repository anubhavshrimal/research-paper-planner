import { cpSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import type { Chat, EditStep, FileEntry, Project, ProjectSummary, Settings, Thread } from "../../model.ts";
import { ROLE_ID } from "../../model.ts";
import { findQuestion, paperFile, VENUES } from "../../questionnaire.ts";
import { makeFolder, newId, now, slug, writeAtomic } from "../disk.ts";
import { UserError } from "../errors.ts";
import { storyMarkdown } from "./story.ts";

const FOLDERS = ["library", "notes", "paper", "guides", "build"];
const MAX_LOG = 300;
const SUBMISSIONS = "submissions.json";
const MAX_SUBMISSIONS = 500;
const EXAMPLE = new URL("../../example", import.meta.url);

const PROJECT = z.looseObject({
  title: z.string(),
  venue: z.string(),
  updatedAt: z.string(),
  rules: z.record(z.string(), z.string()),
  answers: z.record(z.string(), z.looseObject({ text: z.string() })),
  proposals: z.array(z.looseObject({ options: z.array(z.unknown()), threadId: z.string() })),
  decisions: z.array(z.unknown()),
  log: z.array(z.unknown()),
});

const readJson = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
export const emptyChat = (roleId: string): Chat => ({
  roleId,
  turns: [],
  messages: [],
  queue: [],
  news: [],
  inherited: 0,
});
export const newThread = (title: string | undefined, placeholder = "New conversation"): Thread => ({
  id: newId(),
  title: title ?? placeholder,
  unnamed: title ? undefined : true,
  createdAt: now(),
  updatedAt: now(),
  models: {},
});

/** How each message from a page ended. A page that never heard the answer asks, so no message runs twice or gets lost. */
interface Submissions {
  received: string[];
  /** Back in the message box, so the app refuses them if they still arrive. */
  withdrawn: string[];
}

export class Store {
  readonly home: string;
  private projects = new Map<string, Project>();

  constructor(home = process.env.RPP_HOME || join(homedir(), ".research-paper-planner")) {
    this.home = resolve(home);
    makeFolder(join(this.home, "projects"));
  }

  readSettings(): Settings | undefined {
    const path = join(this.home, "settings.json");
    return existsSync(path) ? readJson<Settings>(path) : undefined;
  }
  writeSettings(settings: Settings) {
    writeAtomic(join(this.home, "settings.json"), JSON.stringify(settings, null, 2));
  }

  dir(id: string) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new UserError("That project does not exist.");
    return join(this.home, "projects", id);
  }

  /** Where the app may write a file of a project. A link on the way could lead anywhere, so it follows none. */
  writePath(id: string, path: string) {
    const root = this.dir(id);
    const parts = path.split("/");
    if (parts.some((p) => ["", ".", ".."].includes(p))) throw new UserError("That file is outside the project.");
    for (let i = 1; i <= parts.length; i++) {
      const place = join(root, ...parts.slice(0, i));
      const found = lstatSync(place, { throwIfNoEntry: false });
      if (!found) break;
      if (i < parts.length ? !found.isDirectory() : !found.isFile())
        throw new UserError(
          `The app does not write to ${parts.slice(0, i).join("/")}, because it is a link or another kind of file. Move it away from ${root}, and try again.`,
        );
    }
    return join(root, ...parts);
  }
  write(id: string, path: string, text: string) {
    writeAtomic(this.writePath(id, path), text);
  }

  submissions(id: string): Submissions {
    const path = this.writePath(id, SUBMISSIONS);
    return existsSync(path) ? readJson<Submissions>(path) : { received: [], withdrawn: [] };
  }
  noteSubmission(id: string, end: keyof Submissions, submission: string) {
    const all = this.submissions(id);
    this.write(id, SUBMISSIONS, JSON.stringify({ ...all, [end]: [...all[end], submission].slice(-MAX_SUBMISSIONS) }));
  }
  forgetSubmission(id: string, submission: string) {
    const { received, withdrawn } = this.submissions(id);
    this.write(id, SUBMISSIONS, JSON.stringify({ received: received.filter((s) => s !== submission), withdrawn }));
  }

  private ids() {
    return readdirSync(join(this.home, "projects")).filter((id) =>
      existsSync(join(this.home, "projects", id, "project.json")),
    );
  }
  private isSupported(id: string) {
    if (this.projects.has(id)) return true;
    try {
      const project = readJson<unknown>(join(this.dir(id), "project.json"));
      return PROJECT.safeParse(project).success && this.threads(id).some((t) => t.main);
    } catch {
      return false;
    }
  }
  unsupported() {
    return this.ids().filter((id) => !this.isSupported(id));
  }

  list(): ProjectSummary[] {
    return this.ids()
      .filter((id) => this.isSupported(id))
      .map((id) => this.get(id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => ({
        id: p.id,
        title: p.title,
        venue: p.venue,
        updatedAt: p.updatedAt,
        answered: Object.values(p.answers).filter((a) => a.text.trim()).length,
        example: p.example ?? false,
      }));
  }

  get(id: string): Project {
    const cached = this.projects.get(id);
    if (cached) return cached;
    const path = join(this.dir(id), "project.json");
    if (!existsSync(path)) throw new UserError("That project does not exist.");
    if (!this.isSupported(id))
      throw new UserError(
        `This version of the app cannot open this paper. It may come from another version, or a file may be damaged. Its files are unchanged, in ${this.dir(id)}`,
      );
    const project = readJson<Project>(path);
    this.projects.set(id, project);
    return project;
  }

  create(title: string, venue: string): Project {
    const name = title.trim() || "Untitled paper";
    const id = `${slug(name, "paper")}-${newId().slice(0, 6)}`;
    const project: Project = {
      id,
      title: name,
      venue: VENUES[venue] ? venue : "arxiv",
      rules: {},
      createdAt: now(),
      updatedAt: now(),
      answers: {},
      proposals: [],
      decisions: [],
      log: [],
    };
    this.makeFolders(id);
    this.projects.set(id, project);
    this.writeThread(id, { ...newThread("Main thread"), main: true });
    this.save(project);
    return project;
  }
  private makeFolders(id: string) {
    for (const folder of FOLDERS) makeFolder(join(this.dir(id), folder));
  }

  save(project: Project, change?: string) {
    project.updatedAt = now();
    if (change) {
      project.log.push({ seq: (project.log.at(-1)?.seq ?? 0) + 1, text: change });
      project.log = project.log.slice(-MAX_LOG);
    }
    this.write(project.id, "project.json", JSON.stringify(project, null, 2));
    this.write(project.id, "STORY.md", storyMarkdown(project));
  }

  duplicate(id: string): Project {
    const from = this.get(id);
    const copy = this.create(`${from.title} (copy)`, from.venue);
    for (const folder of FOLDERS.filter((f) => f !== "build"))
      if (existsSync(join(this.dir(id), folder)))
        cpSync(join(this.dir(id), folder), join(this.dir(copy.id), folder), { recursive: true });
    const { answers, decisions, rules } = structuredClone(from);
    Object.assign(copy, { answers, decisions, rules });
    this.save(copy);
    return copy;
  }

  addExample(): Project {
    const id = `example-${newId().slice(0, 6)}`;
    cpSync(EXAMPLE, this.dir(id), { recursive: true });
    this.makeFolders(id);
    const project = { ...readJson<Project>(join(this.dir(id), "project.json")), id };
    this.projects.set(id, project);
    this.save(project);
    return project;
  }

  private moveToTrash(path: string, name: string) {
    makeFolder(join(this.home, "trash"));
    renameSync(path, join(this.home, "trash", `${name}-${Date.now()}`));
  }
  remove(id: string) {
    this.get(id);
    this.moveToTrash(this.dir(id), id);
    this.projects.delete(id);
  }

  setAnswer(id: string, questionId: string, text: string, by: string, threadId?: string, edit?: EditStep) {
    const project = this.get(id);
    const question = findQuestion(questionId);
    if (!question) throw new UserError(`There is no question ${questionId}.`);
    const before = project.answers[questionId]?.text ?? "";
    if (before === text) return;
    project.answers[questionId] = {
      text,
      at: now(),
      by,
      before,
      threadId,
      edit,
    };
    this.save(
      project,
      text.trim()
        ? `The author's answer to ${questionId} (${question.text}) is now, word for word:\n"${text}"`
        : `The author cleared the answer to ${questionId} (${question.text}).`,
    );
  }

  importAnswers(data: unknown, venue: string): Project {
    const paper = paperFile.read(data);
    if (!paper)
      throw new UserError("This file has no questionnaire answers. Use the JSON export from the website or the app.");
    const project = this.create(paper.title, paper.venue ?? venue);
    for (const [id, text] of Object.entries(paper.answers)) project.answers[id] = { text, at: now(), by: "import" };
    this.save(project);
    return project;
  }
  exportAnswers(id: string) {
    const { title, venue, answers } = this.get(id);
    return paperFile.write({
      title,
      venue,
      answers: Object.fromEntries(Object.entries(answers).map(([q, a]) => [q, a.text])),
    });
  }

  private threadFolder(threadId: string) {
    if (!/^[a-z0-9]+$/.test(threadId)) throw new UserError("That conversation does not exist.");
    return `chats/${threadId}`;
  }
  private threadDir(id: string, threadId: string) {
    return join(this.dir(id), this.threadFolder(threadId));
  }
  private chatFile(threadId: string, roleId: string) {
    if (!ROLE_ID.test(roleId)) throw new UserError("That teammate is not on the team.");
    return `${this.threadFolder(threadId)}/${roleId}.json`;
  }

  threads(id: string): Thread[] {
    const root = join(this.dir(id), "chats");
    if (!existsSync(root)) return [];
    return readdirSync(root)
      .filter((t) => existsSync(join(root, t, "thread.json")))
      .map((t) => this.thread(id, t))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  thread(id: string, threadId: string): Thread {
    const path = join(this.threadDir(id, threadId), "thread.json");
    if (!existsSync(path)) throw new UserError("That conversation does not exist.");
    return readJson<Thread>(path);
  }
  writeThread(id: string, thread: Thread) {
    this.write(id, `${this.threadFolder(thread.id)}/thread.json`, JSON.stringify(thread, null, 1));
  }
  removeThread(id: string, threadId: string) {
    this.thread(id, threadId);
    this.moveToTrash(this.threadDir(id, threadId), `${id}-chat-${threadId}`);
  }

  chatRoles(id: string, threadId: string) {
    return readdirSync(this.threadDir(id, threadId))
      .filter((name) => name.endsWith(".json") && !["thread.json", "undo.json"].includes(name))
      .map((name) => name.slice(0, -".json".length));
  }
  readChat(id: string, threadId: string, roleId: string): Chat {
    const path = join(this.dir(id), this.chatFile(threadId, roleId));
    return existsSync(path) ? readJson<Chat>(path) : emptyChat(roleId);
  }
  writeChat(id: string, threadId: string, chat: Chat) {
    this.write(id, this.chatFile(threadId, chat.roleId), JSON.stringify(chat, null, 1));
  }
  undoPath(id: string, threadId: string) {
    return this.writePath(id, `${this.threadFolder(threadId)}/undo.json`);
  }

  files(id: string): FileEntry[] {
    const root = this.dir(id);
    const out: FileEntry[] = [];
    const walk = (folder: string, depth: number) => {
      if (depth > 5 || out.length > 1000) return;
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory()) walk(path, depth + 1);
        else if (entry.isFile()) {
          const s = statSync(path);
          out.push({ path: relative(root, path).split(sep).join("/"), size: s.size, at: s.mtime.toISOString() });
        }
      }
    };
    for (const folder of FOLDERS) if (existsSync(join(root, folder))) walk(join(root, folder), 0);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  filePath(id: string, path: string) {
    const root = realpathSync(this.dir(id));
    const wanted = resolve(root, path);
    if (!existsSync(wanted)) throw new UserError("That file does not exist.");
    const real = realpathSync(wanted);
    if (!FOLDERS.some((f) => real.startsWith(join(root, f) + sep)) || !statSync(real).isFile())
      throw new UserError("That file is outside the project.");
    return real;
  }

  uploadPath(id: string, name: string) {
    this.get(id);
    const clean = basename(name.replaceAll("\\", "/"))
      .replace(/[^\p{L}\p{N}._ -]/gu, "_")
      .replace(/^\.+/, "")
      .slice(0, 120);
    if (!clean) throw new UserError("That file name cannot be used.");
    return this.writePath(id, `library/${clean}`);
  }
}
