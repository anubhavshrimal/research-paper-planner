import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";
import type { ProjectState, Role, RoomEvent, Settings, SettingsChange, Start } from "../../model.ts";
import { ACCESS_LEVELS, HARNESS_IDS, MAX_QUOTE } from "../../model.ts";
import { paperFile, VENUES, venueName } from "../../questionnaire.ts";
import { ChangedError, checkBase, UserError } from "../errors.ts";
import type { Agents } from "../harness/agents.ts";
import { checkPaper } from "../paper/checks.ts";
import { changeRule, guideInfo, writeGuides } from "../paper/guides.ts";
import { findEngine } from "../paper/latex.ts";
import type { Store } from "../paper/store.ts";
import type { Room } from "../room/room.ts";
import { TASKS } from "../team/tasks.ts";
import { checkModel } from "../team/team.ts";
import { serveFile, upload } from "./files.ts";
import { HttpError, parse, parseAs, send } from "./respond.ts";

export interface ApiDeps {
  store: Store;
  room: Room;
  agents: Agents;
  settings: { current(): Settings; refresh(): Settings; change(change: SettingsChange): Settings };
}
interface Request {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
}

const ADDED = z.array(z.string()).max(10).default([]);
const QUOTES = z
  .array(
    z.object({
      from: z.string().max(60),
      text: z.string().trim().min(1).max(MAX_QUOTE),
      comment: z.string().max(4000),
    }),
  )
  .max(20)
  .default([]);
const MODEL_CHOICE = z.object({
  harness: z.enum(HARNESS_IDS),
  model: z.string().max(200),
  effort: z.string().max(20),
  access: z.enum(ACCESS_LEVELS).optional(),
});
const PROPOSAL_CHOICE = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    text: z.string().max(50_000),
    note: z.string().max(20_000).optional(),
    quotes: QUOTES,
    base: z.string().optional(),
  }),
  z
    .object({ action: z.literal("reply"), text: z.string().trim().max(100_000), added: ADDED, quotes: QUOTES })
    .refine(({ text, quotes }) => text || quotes.length),
  z.object({ action: z.literal("reject") }),
  z.object({ action: z.literal("reopen") }),
]);
const RULE_CHANGE = z.object({ guide: z.string(), text: z.string().max(20_000), base: z.string() });
const ROLES = z.array(z.custom<Role>((role) => typeof role === "object"));
const SETTINGS_CHANGE = {
  team: z.object({ roles: ROLES, base: ROLES }).optional(),
  rule: RULE_CHANGE.extend({ venue: z.string().optional() }).optional(),
  favourite: z.object({ key: z.string().max(300), isOn: z.boolean() }).optional(),
};
const HEARTBEAT = 20_000;

async function parseChange<S extends z.ZodRawShape>(req: IncomingMessage, shape: S) {
  const change = await parse(req, shape);
  if (!Object.keys(change).some((name) => name !== "base")) throw new UserError("There is no change in that request.");
  return change;
}

export function createApi({ store, room, agents, settings }: ApiDeps) {
  const { chats, approvals, threads, rewinds, builds, policy } = room;

  function stream({ req, res }: Request, projectId: string) {
    store.get(projectId);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write(": hello\n\n");
    const onEvent = (event: RoomEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const heartbeat = setInterval(() => res.write(": beat\n\n"), HEARTBEAT);
    chats.events.on(projectId, onEvent);
    req.on("close", () => {
      clearInterval(heartbeat);
      chats.events.off(projectId, onEvent);
    });
  }

  function projectState(id: string): ProjectState {
    const project = store.get(id);
    const checks = checkPaper(join(store.dir(id), "paper"));
    try {
      writeGuides(store, project, settings.current());
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      checks.unshift({ level: "problem", text: error.message });
    }
    const files = store.files(id);
    return {
      project,
      files,
      build: builds.state(id, files),
      checks,
      folder: store.dir(id),
      threads: threads.list(id),
      approvals: approvals.of(id),
      policyAsked: policy.asked(id),
    };
  }

  async function changeProject(req: IncomingMessage, id: string) {
    const change = await parseChange(req, {
      title: z.string().min(1).max(300).optional(),
      base: z.string().optional(),
      venue: z.string().optional(),
      rule: RULE_CHANGE.optional(),
    });
    const project = store.get(id);
    const rules = change.rule && changeRule(project.rules, change.rule);
    if (change.title) checkBase(project.title, change.base, change.title);
    const news: string[] = [];
    if (change.title && change.title !== project.title) {
      project.title = change.title;
      news.push(`The paper's title is now "${change.title}".`);
    }
    if (change.venue && VENUES[change.venue] && change.venue !== project.venue) {
      project.venue = change.venue;
      news.push(`The target venue is now ${venueName(change.venue)}. guides/venue.md is updated.`);
    }
    if (rules) {
      project.rules = rules;
      news.push("The author changed their rules for this paper. Read the guides again before you write.");
    }
    if (news.length) {
      store.save(project, news.join(" "));
      writeGuides(store, project, settings.current());
      chats.projectChanged(id);
      if (change.venue) policy.venueChanged(id);
    }
    return project;
  }

  /** Runs what a page sent, unless it ran before. The page can then ask what became of it. */
  function once(req: IncomingMessage, id: string, run: () => unknown, isReturned = false) {
    const submission = req.headers["x-submission"];
    if (typeof submission !== "string") return run() ?? {};
    const { received, withdrawn } = store.submissions(id);
    if (withdrawn.includes(submission)) throw new UserError("This went back to the message box.");
    if (received.includes(submission)) return {};
    // A crash halfway may leave a message both in the chat and in the message box, but never in neither.
    if (!isReturned) {
      const result = run() ?? {};
      store.noteSubmission(id, "received", submission);
      return result;
    }
    store.noteSubmission(id, "received", submission);
    try {
      return run() ?? {};
    } catch (error) {
      store.forgetSubmission(id, submission);
      throw error;
    }
  }

  /** Which of these the app has. It refuses the others from now on, because the page takes them back. */
  function settleSubmissions(id: string, ids: string[]) {
    const { received, withdrawn } = store.submissions(id);
    for (const submission of ids)
      if (![...received, ...withdrawn].includes(submission)) store.noteSubmission(id, "withdrawn", submission);
    return { received: ids.filter((submission) => received.includes(submission)) };
  }

  function withdrawDecision(id: string, at: string) {
    const project = store.get(id);
    const gone = project.decisions.find((d) => d.at === at);
    if (!gone) throw new UserError("That decision is already gone.");
    project.decisions = project.decisions.filter((d) => d !== gone);
    store.save(project, `The author withdrew this decision, so it no longer holds: "${gone.text}"`);
    chats.projectChanged(id);
  }

  async function threadApi(
    { req, res, url }: Request,
    id: string,
    threadId: string,
    [action = "", roleId = "", item = ""]: string[],
  ) {
    switch (`${req.method} ${action}`.trim()) {
      case "GET":
        return send(res, threads.state(id, threadId));
      case "PATCH": {
        const change = await parseChange(req, {
          title: z.string().max(200).optional(),
          base: z.string().optional(),
          settled: z.boolean().optional(),
          main: z.literal(true).optional(),
          models: z.record(z.string(), MODEL_CHOICE.nullable()).optional(),
        });
        for (const choice of Object.values(change.models ?? {})) if (choice) checkModel(choice.model, choice.effort);
        return send(res, threads.update(id, threadId, change));
      }
      case "DELETE":
        if (url.searchParams.has("unused") && !threads.isUnused(id, threadId)) return send(res, {});
        threads.remove(id, threadId);
        return send(res, {});
      case "POST messages": {
        const message = await parse(req, { text: z.string().trim().max(100_000), added: ADDED, quotes: QUOTES });
        if (!message.text && !message.quotes.length) throw new UserError("Write a message first.");
        const { text, added, quotes } = message;
        return send(
          res,
          once(req, id, () => room.post(id, threadId, roleId, text, { added, quotes })),
          202,
        );
      }
      case "POST tasks": {
        const options = await parse(req, {
          note: z.string().max(20_000).default(""),
          questions: z.array(z.string()).max(60).default([]),
          added: ADDED,
          quotes: QUOTES,
        });
        return send(
          res,
          once(req, id, () => room.runTask(id, threadId, roleId, options)),
          202,
        );
      }
      case "POST fork": {
        const options = await parse(req, {
          side: z.boolean().default(false),
          title: z.string().max(200).optional(),
          roleId: z.string().optional(),
          turnId: z.string().optional(),
        });
        return send(res, threads.fork(id, threadId, options));
      }
      case "POST promote":
        threads.promote(id, threadId);
        return send(res, {});
      case "POST stop":
        room.stop(id, threadId, roleId);
        return send(res, {});
      case "DELETE queue":
        return send(
          res,
          once(req, id, () => room.unqueue(id, threadId, roleId, item), true),
        );
      case "POST queue":
        room.sendNow(id, threadId, roleId, item);
        return send(res, {});
      case "GET rewind":
        return send(res, rewinds.preview(id, threadId, roleId, item));
      case "POST rewind": {
        const seen = z.object({ chat: z.string(), files: z.string() });
        const choice = await parse(req, { files: z.boolean(), seen });
        return send(
          res,
          once(req, id, () => rewinds.rewind(id, threadId, roleId, item, choice), true),
        );
      }
      case "POST undo": {
        const choice = await parse(req, { files: z.boolean().optional(), discard: z.string().optional() });
        return send(res, { lost: rewinds.undo(id, threadId, choice) });
      }
    }
    throw new HttpError(404, "Not found.");
  }

  async function projectApi(request: Request, id: string, [what = "", item = "", ...more]: string[]) {
    const { req, res, url } = request;
    store.get(id);
    if (what === "threads" && item) return threadApi(request, id, item, more);
    switch (`${req.method} ${what}`.trim()) {
      case "GET":
        return send(res, projectState(id));
      case "PATCH":
        return send(res, await changeProject(req, id));
      case "DELETE":
        if (chats.busy(id)) throw new UserError("Someone is still working on this paper. Stop them first.");
        if (builds.isRunning(id)) throw new UserError("The PDF is still being built. Stop that first.");
        policy.end(id, false);
        chats.forget(id);
        store.remove(id);
        return send(res, {});
      case "POST duplicate":
        return send(res, store.duplicate(id));
      case "GET guides":
        return send(res, guideInfo(store.get(id).venue));
      case "GET events":
        return stream(request, id);
      case "GET export": {
        const name = encodeURIComponent(paperFile.fileName(store.get(id), "json").toWellFormed());
        const plain = name.replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${plain}`);
        return send(res, store.exportAnswers(id));
      }
      case "PUT answers": {
        const { text, base, edit } = await parse(req, {
          text: z.string().max(50_000),
          base: z.string().optional(),
          edit: z.object({ id: z.string().max(60), step: z.number() }).optional(),
        });
        const saved = store.get(id).answers[item];
        const other = saved?.text ?? "";
        const isSameTyping = edit && saved?.edit?.id === edit.id;
        if (!isSameTyping) checkBase(other, base, text);
        else if (edit.step < (saved?.edit?.step ?? 0)) throw new ChangedError(other);
        store.setAnswer(id, item, text, "you", undefined, edit);
        chats.projectChanged(id);
        return send(res, { savedAt: store.get(id).updatedAt });
      }
      case "POST proposals": {
        const choice = await parseAs(req, PROPOSAL_CHOICE);
        return send(
          res,
          once(req, id, () => room.decide(id, item, choice)),
        );
      }
      case "POST submissions": {
        const { ids } = await parse(req, { ids: z.array(z.string().max(100)).max(100) });
        return send(res, settleSubmissions(id, ids));
      }
      case "POST threads": {
        const { title } = await parse(req, { title: z.string().trim().min(1).max(200).optional() });
        return send(res, threads.create(id, title));
      }
      case "POST build": {
        const { canDownload } = await parse(req, { canDownload: z.boolean().default(false) });
        room.build(id, canDownload);
        return send(res, {}, 202);
      }
      case "DELETE build":
        builds.stop(id);
        return send(res, {});
      case "POST approvals": {
        const { ok, always } = await parse(req, { ok: z.boolean(), always: z.boolean().default(false) });
        approvals.answer(id, item, ok, always);
        return send(res, {});
      }
      case "POST policy": {
        const { asked, venue, isConfirmed } = await parse(req, {
          asked: z.string(),
          venue: z.string(),
          isConfirmed: z.boolean(),
        });
        policy.answer(id, asked, venue, isConfirmed);
        return send(res, {});
      }
      case "DELETE decisions":
        withdrawDecision(id, item);
        return send(res, {});
      case "PUT files": {
        const file = await upload(req, store, id, item);
        chats.projectChanged(id);
        return send(res, file);
      }
      case "GET files":
        return serveFile(req, res, store.filePath(id, url.searchParams.get("path") ?? ""), url.searchParams);
    }
    throw new HttpError(404, "Not found.");
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const [, , area = "", id, ...rest] = url.pathname.split("/").map(decodeURIComponent);
    if (area === "projects" && id) return projectApi({ req, res, url }, id, rest);
    switch (`${req.method} ${area}`) {
      case "GET start":
        return send(res, {
          harnesses: agents.list(),
          settings: settings.refresh(),
          tasks: TASKS,
          projects: store.list(),
          unsupported: store.unsupported(),
          home: store.home,
        } satisfies Start);
      case "GET agents":
        return send(res, await agents.status(id ?? ""));
      case "POST agents":
        return send(res, await agents.checkAgain(id ?? ""));
      case "GET latex":
        return send(res, { engine: (await findEngine())?.id });
      case "PATCH settings":
        return send(res, settings.change(await parseChange(req, SETTINGS_CHANGE)));
      case "POST projects": {
        const { title, venue } = await parse(req, { title: z.string().max(300), venue: z.string() });
        return send(res, store.create(title, venue));
      }
      case "POST example": {
        const project = store.addExample();
        builds.recordExampleSources(project.id);
        return send(res, project);
      }
      case "POST import": {
        const { data, venue } = await parse(req, { data: z.unknown(), venue: z.string() });
        return send(res, store.importAnswers(data, venue));
      }
    }
    throw new HttpError(404, "Not found.");
  }

  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    try {
      await route(req, res, url);
    } catch (error) {
      if (!(error instanceof ChangedError)) throw error;
      send(res, { other: error.now });
    }
  };
}
