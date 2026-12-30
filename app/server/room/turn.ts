import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Access, Added, Chat, Quote, Role, TurnRecord, Typed } from "../../model.ts";
import { ACCESS_NAMES, accessOf, canTake, NATIVE_BUILD, NO_PAPER } from "../../model.ts";
import { makeFolder, newId, now } from "../disk.ts";
import { StoppedError, UserError } from "../errors.ts";
import type { Harness, Turn } from "../harness/types.ts";
import { HarnessError } from "../harness/types.ts";
import type { Builds } from "../paper/builds.ts";
import { NO_LATEX } from "../paper/builds.ts";
import { copyPaper } from "../paper/copy.ts";
import { venueText, writeGuides } from "../paper/guides.ts";
import type { History } from "../paper/history.ts";
import { findEngine } from "../paper/latex.ts";
import { systemPrompt, WEB } from "../team/team.ts";
import { toolsFor } from "../team/tools.ts";
import type { Approvals } from "./approvals.ts";
import type { Chats, LiveChat } from "./chats.ts";
import type { Policy } from "./policy.ts";
import { NOT_CONFIRMED } from "./policy.ts";
import type { PromptParts } from "./prompt.ts";
import { buildPrompt } from "./prompt.ts";
import { Transcript } from "./transcript.ts";

export interface SendOptions {
  from?: string;
  fresh?: boolean;
  signal?: AbortSignal;
  shown?: string;
  typed?: Typed;
  added?: Added;
  quotes?: Quote[];
  askedBy?: string;
  onReport?(path: string): void;
}

export interface TurnTools {
  chats: Chats;
  approvals: Approvals;
  builds: Builds;
  policy: Policy;
  history: History;
  harnesses: Harness[];
  send(projectId: string, threadId: string, roleId: string, text: string, options: SendOptions): Promise<string>;
}

// A PDF beside its own LaTeX may be older than it.
const isNotForReview = (path: string) =>
  /outline\.md$/.test(path) || (/\.pdf$/i.test(path) && existsSync(path.replace(/\.pdf$/i, ".tex")));

function makeReviewFolder({ store }: Chats, projectId: string, roleId: string) {
  const paper = join(store.dir(projectId), "paper");
  if (!existsSync(paper)) throw new UserError(NO_PAPER);
  const folder = join(store.home, "reviews", `${newId()}-${roleId}`);
  makeFolder(folder);
  copyPaper(paper, join(folder, "paper"), isNotForReview);
  writeFileSync(join(folder, "venue.md"), venueText(store.get(projectId).venue));
  return folder;
}

function takeSnapshot(history: History, projectId: string) {
  try {
    return { snapshot: history.take(projectId) };
  } catch (error) {
    console.error("Could not save a copy of the files:", error);
    return {};
  }
}

interface Question {
  to: string;
  text: string;
  background: boolean;
  signal: AbortSignal;
  askedBy: string;
}
async function askTeammate(
  { chats, send }: TurnTools,
  live: LiveChat,
  transcript: Transcript,
  { to, text, background, signal, askedBy }: Question,
) {
  const teammate = chats.role(to);
  if (teammate.kind === "moderator") throw new UserError("You cannot ask yourself.");
  if (teammate.kind === "reviewer")
    throw new UserError("Reviewers stay independent. The author starts a fresh review from Tasks.");
  const card = transcript.addCard({ ask: { to, reply: "" } }, text, "working");
  chats.save(live);
  const settle = (status: "done" | "stopped" | "error", reply: string) => {
    card.status = status;
    card.ask = { to, reply, at: now() };
    transcript.show(card);
    chats.save(live);
  };
  const work = send(live.projectId, live.threadId, to, text, {
    from: live.roleId,
    askedBy,
    signal: background ? undefined : signal,
  }).then(
    (reply) => {
      settle("done", reply);
      return reply;
    },
    (error: Error) => {
      settle(error instanceof StoppedError ? "stopped" : "error", error.message);
      throw error;
    },
  );
  if (!background) return work;
  const news = work.then(
    (reply) => `${teammate.name} finished the work you asked for:\n${reply}`,
    (error: Error) => `${teammate.name} could not finish: ${error.message}`,
  );
  void news.then((text) => {
    if (!live.chat.messages.includes(card)) return;
    live.chat.news.push(text);
    chats.save(live);
  });
  return `${teammate.name} is working on it. You will get the result with a later message.`;
}

/** A build outside Docker can read what the agent itself may not, so the author decides. */
async function buildPdf({ builds, approvals, policy }: TurnTools, live: LiveChat, access: Access, signal: AbortSignal) {
  const engine = await findEngine();
  if (!engine) throw new UserError(NO_LATEX);
  const request = { title: "Build the PDF", detail: NATIVE_BUILD, always: "PDF builds" };
  if (engine.id !== "docker" && access !== "full" && !(await approvals.ask(live, request, signal)))
    throw new UserError("The author did not allow this build.");
  // Last, because the venue can change while the author decides.
  if (!(await policy.confirm(live.projectId, signal))) throw new UserError(NOT_CONFIRMED);
  return builds.startNext(live.projectId, { engine, signal });
}

/** The explorer writes notes, and the other roles only read unless the author lets them edit. */
const canWritePaper = (role: Role) => role.kind !== "explorer" && accessOf(role) !== "read";

/** A follow-up question goes to the reviewer who read that copy of the paper. */
function reviewFolder(chats: Chats, { projectId, roleId, chat }: LiveChat, isFresh: boolean) {
  const known = isFresh ? undefined : chat.turns.findLast((t) => t.cwd && existsSync(t.cwd))?.cwd;
  // Agents compare real paths when they keep a reviewer inside its folder.
  return realpathSync(known ?? makeReviewFolder(chats, projectId, roleId));
}

function harnessFor(role: Role, harnesses: Harness[]) {
  const harness = harnesses.find((h) => h.id === role.harness);
  if (!harness)
    throw new HarnessError(
      `This version of the app does not know the agent "${role.harness}". Choose another one for ${role.name}.`,
    );
  if (!canTake(harness, role))
    throw new HarnessError(
      `${harness.name} cannot work with the permission "${ACCESS_NAMES[accessOf(role)]}". Choose another agent for ${role.name}${role.kind === "reviewer" ? "" : ", or another permission"}.`,
    );
  return harness;
}

/** What was said after the agent's own last turn, such as while the role had another agent. */
function messagesSince(last: TurnRecord, { turns, messages }: Chat) {
  const later = new Set(turns.slice(turns.indexOf(last) + 1).map((t) => t.id));
  return messages.filter((m) => later.has(m.turn));
}

export async function runTurn(tools: TurnTools, live: LiveChat, text: string, options: SendOptions): Promise<string> {
  if (options.signal?.aborted) throw new StoppedError();
  const { chats, approvals } = tools;
  const { store } = chats;
  const { projectId, threadId, roleId, chat } = live;
  const project = store.get(projectId);
  const thread = store.thread(projectId, threadId);
  const role = chats.role(roleId, thread);

  const abort = new AbortController();
  live.abort = abort;
  const stopToo = () => abort.abort();
  options.signal?.addEventListener("abort", stopToo, { once: true });

  const last = options.fresh ? undefined : chat.turns.findLast((t) => t.session && t.harness === role.harness);
  const access = accessOf(role);
  const record: TurnRecord = {
    id: newId(),
    at: now(),
    harness: role.harness,
    cwd: "",
    access,
    seen: last?.seen ?? 0,
    askedBy: options.askedBy,
  };
  const earlier = options.fresh ? [] : [...chat.messages];
  const missed = last ? messagesSince(last, chat) : earlier;
  const { news } = chat;
  chat.news = [];
  chat.turns.push(record);

  const transcript = new Transcript(chats, live, record.id);
  transcript.add(options.from ?? "you", options.shown ?? text, "done", {
    via: { harness: role.harness, model: role.model },
    added: options.added?.titles,
    quotes: options.quotes,
    typed: options.typed,
  });
  chats.save(live);

  const card = (extra: Parameters<Transcript["addCard"]>[0]) => {
    transcript.addCard(extra);
    chats.projectChanged(projectId);
  };
  const base: Omit<Turn, "system" | "cwd" | "prompt" | "resume"> = {
    model: role.model,
    effort: role.effort,
    access,
    confined: role.kind === "reviewer",
    web: WEB.includes(role.kind),
    tools: toolsFor(role),
    signal: abort.signal,
    context: {
      store,
      projectId,
      threadId,
      turn: record.id,
      role,
      ask: (to, text, background) =>
        askTeammate(tools, live, transcript, { to, text, background, signal: abort.signal, askedBy: record.id }),
      showProposal: (proposalId) => card({ proposalId }),
      show: (file) => card({ show: file }),
      build: () => buildPdf(tools, live, access, abort.signal),
      projectChanged: () => chats.projectChanged(projectId),
    },
    onSession: (id) => {
      record.session = id;
      chats.save(live);
    },
    onCursor: (cursor) => {
      record.cursor = cursor;
    },
    onText: (delta) => transcript.write(delta),
    onActivity: (activity) => {
      live.activity = activity;
      chats.busyChanged(live);
    },
    approve: (request) => approvals.ask(live, request, abort.signal),
  };
  const parts: PromptParts = {
    text,
    quotes: options.quotes,
    added: options.added?.text,
    news,
    project,
    thread,
    chat,
    role,
    access,
    name: chats.name,
  };

  try {
    const harness = harnessFor(role, tools.harnesses);
    if (canWritePaper(role) && !tools.policy.isConfirmed(projectId)) {
      base.onActivity("Waiting until you confirm the AI guidelines");
      if (!(await tools.policy.confirm(projectId, abort.signal)))
        throw abort.signal.aborted ? new StoppedError() : new UserError(NOT_CONFIRMED);
      base.onActivity("");
    }
    // The venue can change while the question waits.
    const system = systemPrompt(role, chats.settings(), project);
    Object.assign(record, takeSnapshot(tools.history, projectId));
    writeGuides(store, project, chats.settings());
    const cwd = role.kind === "reviewer" ? reviewFolder(chats, live, Boolean(options.fresh)) : store.dir(projectId);
    record.cwd = cwd;
    let seen = project.log.at(-1)?.seq ?? 0;
    try {
      const resume = last?.session
        ? { session: last.session, branch: Boolean(last.shared), cursor: last.cursor }
        : undefined;
      await harness.run({ ...base, system, cwd, prompt: buildPrompt(parts, last, missed), resume });
    } catch (error) {
      const canRestart =
        error instanceof HarnessError && error.lostSession && last && !transcript.reply && !abort.signal.aborted;
      if (!canRestart) throw error;
      delete record.session;
      seen = project.log.at(-1)?.seq ?? 0;
      await harness.run({ ...base, system, cwd, prompt: buildPrompt(parts, undefined, earlier) });
    }
    if (abort.signal.aborted) throw new StoppedError();
    record.seen = seen;
    const reply = transcript.reply.trim();
    if (!reply) throw new HarnessError("There was no reply. Try again.");
    transcript.end("done");
    if (role.kind === "reviewer" && options.fresh) {
      const name = `${now().slice(0, 16).replace(":", "")}-${roleId}-${record.id}.md`;
      store.write(projectId, `notes/reviews/${name}`, `${reply}\n`);
      options.onReport?.(`notes/reviews/${name}`);
    }
    return reply;
  } catch (error) {
    // Without a session the agent never read them, so they go with the next message.
    if (!record.session) chat.news = [...news, ...chat.news];
    if (abort.signal.aborted) {
      if (!transcript.end("stopped")) transcript.add(roleId, "", "stopped");
    } else {
      transcript.end("error");
      transcript.add(roleId, (error as Error).message, "error");
    }
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", stopToo);
    // Closes a question that the agent left open when it failed.
    abort.abort();
    live.abort = undefined;
    record.endedAt = now();
    chats.save(live);
    chats.projectChanged(projectId);
  }
}
