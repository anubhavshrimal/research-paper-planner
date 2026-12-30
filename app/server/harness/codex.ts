import type { ChildProcess } from "node:child_process";
import type { HarnessStatus } from "../../model.ts";
import { ACCESS_LEVELS } from "../../model.ts";
import type { Json } from "./jsonrpc.ts";
import { JsonRpc, NoAnswerError } from "./jsonrpc.ts";
import { agentEnv, findProgram, spawnAgent, stopGroup, versionOf } from "./process.ts";
import type { Harness, ToolAccess, Turn } from "./types.ts";
import { HarnessError, shown } from "./types.ts";

interface FileChange {
  path: string;
  kind: { type: "add" | "delete" | "update"; move_path?: string | null };
  diff: string;
}
interface Item {
  id: string;
  type: string;
  text?: string;
  /** Not every model says. "commentary" is a progress note. */
  phase?: string | null;
  command?: string;
  changes?: FileChange[];
}
interface Running {
  threadId: string;
  turn: Turn;
  /** Empty until Codex names the turn. What arrives before that has to wait. */
  turnId: string;
  named: Promise<void>;
  early: [method: string, params: Json][];
  isStarted: boolean;
  isStuck: boolean;
  wrote: boolean;
  seen: Set<string>;
  /** Progress notes of an advisor. They are shown only when no answer comes. */
  notes: Map<string, string>;
  changes: Map<string, string>;
  end(error?: Error): void;
}

const STOP_LIMIT = 15_000;
// Codex itself gives up after 30 seconds, and says why.
const TOOLS_START_SECONDS = 30;
const TOOLS_LIMIT = 40_000;

const READ_ONLY = { sandbox: "read-only", sandboxPolicy: { type: "readOnly" } } as const;
const WRITE_IN_FOLDER = { sandbox: "workspace-write", sandboxPolicy: { type: "workspaceWrite" } } as const;
const POLICY = {
  read: { ...READ_ONLY, approvalPolicy: "on-request", approvalsReviewer: "user" },
  ask: { ...READ_ONLY, approvalPolicy: "untrusted", approvalsReviewer: "user" },
  edits: { ...WRITE_IN_FOLDER, approvalPolicy: "on-request", approvalsReviewer: "user" },
  auto: { ...WRITE_IN_FOLDER, approvalPolicy: "on-request", approvalsReviewer: "auto_review" },
  // "never" would also turn down our own tools.
  full: {
    sandbox: "danger-full-access",
    sandboxPolicy: { type: "dangerFullAccess" },
    approvalPolicy: {
      granular: {
        sandbox_approval: false,
        rules: false,
        skill_approval: false,
        request_permissions: false,
        mcp_elicitations: true,
      },
    },
    approvalsReviewer: "user",
  },
} as const;

interface ToolStatus {
  name: string;
  /** Older versions do not say. */
  runtimeStatus?: string | null;
  tools: Json;
  toolsError?: string | null;
}
interface Opened {
  thread: { id: string };
  activePermissionProfile?: { id: string } | null;
}

const CONFINED = "rpp-reviewer";
const CANNOT_CONFINE =
  "This version of Codex cannot keep a reviewer inside its folder. Update Codex, or choose another agent for this reviewer.";

const isNote = ({ turn }: Running, { type, phase }: Item) =>
  type === "agentMessage" && phase === "commentary" && turn.context.role.kind === "advisor";

function describe({ path, kind, diff }: FileChange) {
  const names = { add: `Add ${path}`, delete: `Delete ${path}`, update: path };
  const what = kind.move_path ? `Move ${path} to ${kind.move_path}` : names[kind.type];
  return diff ? `${what}\n${shown(diff)}` : what;
}

function explain(message: string) {
  if (/log ?in|authenticat|unauthorized|401|api key|credential/i.test(message))
    return new HarnessError(`Codex is not signed in. Run \`codex login\` in a terminal and try again.\n\n${message}`);
  return new HarnessError(message || "Codex stopped without an answer.");
}

export class Codex implements Harness {
  readonly id = "codex";
  readonly name = "Codex";
  readonly access = ACCESS_LEVELS;
  readonly hint = "Install it with `npm install -g @openai/codex`, then run `codex login`.";
  private readonly mcp: ToolAccess;
  private child?: ChildProcess;
  private rpc?: JsonRpc;
  private ready?: Promise<void>;
  private running = new Map<string, Running>();
  private loaded = new Set<string>();
  private reloading = new Map<string, () => void>();
  private userServers: string[] = [];
  private sandboxProgram?: Promise<string>;
  private stale = false;
  private turns = 0;
  private checks = 0;
  private readonly stopLimit: number;
  private readonly toolsLimit: number;

  constructor(mcp: ToolAccess, stopLimit = STOP_LIMIT, toolsLimit = TOOLS_LIMIT) {
    this.mcp = mcp;
    this.stopLimit = stopLimit;
    this.toolsLimit = toolsLimit;
  }

  find() {
    return findProgram("codex", process.env.RPP_CODEX_PATH);
  }

  async check(signal: AbortSignal): Promise<HarnessStatus> {
    const version = await versionOf(this.find() ?? "", signal);
    signal.throwIfAborted();
    const giveUp = () => {
      if (!this.turns) this.stop();
    };
    signal.addEventListener("abort", giveUp, { once: true });
    this.checks++;
    try {
      await this.start();
      const { data } = (await this.request("model/list", {})) as {
        data: { model: string; displayName: string; hidden: boolean }[];
      };
      return { version, models: data.filter((m) => !m.hidden).map((m) => ({ id: m.model, name: m.displayName })) };
    } finally {
      this.checks--;
      signal.removeEventListener("abort", giveUp);
      this.retireIfStale();
    }
  }

  reset() {
    this.stale = true;
    this.retireIfStale();
  }

  /** Ends the process once nobody else needs it, when it is out of date or a turn in it cannot be stopped. */
  private retireIfStale() {
    const stuck = [...this.running.values()].filter((r) => r.isStuck).length;
    if ((this.stale || stuck) && this.turns === stuck && !this.checks) {
      this.stale = false;
      this.stop();
    }
  }

  stop() {
    const child = this.child;
    this.drop(new HarnessError("Codex was stopped."));
    if (child) stopGroup(child);
  }

  private drop(error: Error) {
    const { rpc } = this;
    this.child = undefined;
    this.rpc = undefined;
    this.ready = undefined;
    this.sandboxProgram = undefined;
    this.loaded.clear();
    rpc?.close(error);
    for (const r of [...this.running.values()]) r.end(error);
  }

  private start() {
    this.ready ??= (async () => {
      const path = this.find();
      if (!path)
        throw new HarnessError("Codex is not installed. Install it, or pick another harness for this role in Team.");
      let stderr = "";
      const child = spawnAgent(path, ["app-server"], {
        env: agentEnv(),
        onStderr: (t) => (stderr = (stderr + t).slice(-2000)),
      });
      this.child = child;
      const rpc = new JsonRpc(child, {
        name: this.name,
        onNotice: (method, params) => this.notice(method, params),
        onRequest: (method, params) => this.answer(method, params),
      });
      this.rpc = rpc;
      const gone = (why: string) => {
        if (this.child === child) this.drop(explain(`${why} ${stderr}`.trim()));
      };
      child.once("error", (e) => gone(e.message));
      child.once("exit", () => gone("Codex closed unexpectedly."));
      await this.request(
        "initialize",
        {
          clientInfo: { name: "research-paper-planner", title: "Research Paper Planner", version: "0.1.0" },
          capabilities: { experimentalApi: true },
        },
        60_000,
      );
      rpc.notify("initialized");
      const { config } = (await this.request("config/read", {}).catch(() => ({ config: {} }))) as {
        config: { mcp_servers?: Json };
      };
      this.userServers = Object.keys(config.mcp_servers ?? {});
    })().catch((error: Error) => {
      this.stop();
      throw error;
    });
    return this.ready;
  }

  private async request(method: string, params: Json, timeout = 120_000): Promise<unknown> {
    const { rpc } = this;
    if (!rpc) throw new HarnessError("Codex is not running.");
    try {
      return await rpc.request(method, params, timeout);
    } catch (error) {
      if (error instanceof NoAnswerError && this.rpc === rpc) this.stop();
      throw error;
    }
  }

  private notice(method: string, params: Json) {
    const isUnloaded =
      method === "thread/closed" ||
      (method === "thread/status/changed" && (params.status as Json | undefined)?.type === "notLoaded");
    if (isUnloaded) this.reloading.get(String(params.threadId))?.();
    const running = this.running.get(String(params.threadId ?? ""));
    if (!running) return;
    if (!running.turnId) return void running.early.push([method, params]);
    const turnId = params.turnId ?? (params.turn as { id: string } | undefined)?.id;
    if (turnId && turnId !== running.turnId) return;
    const item = params.item as Item | undefined;
    if (method === "turn/started") {
      running.isStarted = true;
      if (running.turn.signal.aborted) this.interrupt(running);
    } else if (method === "item/started" && item) {
      if (item.type === "commandExecution") running.turn.onActivity("Running a command");
      else if (item.type === "fileChange") {
        running.turn.onActivity("Editing");
        running.changes.set(item.id, (item.changes ?? []).map(describe).join("\n\n"));
      } else if (item.type === "webSearch") running.turn.onActivity("Searching the web");
      else if (item.type === "mcpToolCall") running.turn.onActivity("Working");
      else if (isNote(running, item)) running.notes.set(item.id, "");
    } else if (method === "item/agentMessage/delta") {
      const id = String(params.itemId);
      const delta = String(params.delta ?? "");
      const note = running.notes.get(id);
      if (note === undefined) this.text(running, id, delta);
      else running.notes.set(id, note + delta);
    } else if (method === "item/completed" && item?.type === "agentMessage" && !running.seen.has(item.id)) {
      if (isNote(running, item)) running.notes.set(item.id, item.text ?? "");
      else {
        running.notes.delete(item.id);
        this.text(running, item.id, item.text ?? "");
      }
    } else if (method === "turn/completed") {
      const done = params.turn as { status: string; error?: { message: string } | null };
      running.end(done.status === "failed" ? explain(done.error?.message ?? "") : undefined);
    }
  }

  private text(r: Running, itemId: string, text: string) {
    if (!r.seen.has(itemId)) {
      r.seen.add(itemId);
      if (r.wrote) r.turn.onText("\n\n");
    }
    if (text.trim()) r.wrote = true;
    r.turn.onText(text);
  }

  private async answer(method: string, params: Json): Promise<unknown> {
    const current = this.running.get(String(params.threadId ?? ""));
    await current?.named;
    const running = params.turnId && params.turnId !== current?.turnId ? undefined : current;
    if (method === "mcpServer/elicitation/request")
      return {
        action: running && params.serverName === "paper" ? "accept" : "decline",
        content: running && params.serverName === "paper" ? {} : null,
        _meta: null,
      };
    if (method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval") {
      if (!running || running.turn.access === "read") return { decision: "decline" };
      const command = typeof params.command === "string" ? params.command : "";
      const reason = typeof params.reason === "string" ? params.reason : "";
      const changes = running.changes.get(String(params.itemId)) ?? "";
      const action = command ? "Run a command" : "Change files";
      const beyond = command ? "outside the sandbox" : "outside the project";
      const ok = await running.turn.approve({
        title: running.turn.access === "ask" ? action : `${action} ${beyond}`,
        detail: [command, changes, reason].filter(Boolean).join("\n\n"),
        always: undefined,
      });
      return { decision: ok ? "accept" : "decline" };
    }
    if (method === "item/permissions/requestApproval") return { permissions: {}, scope: "turn" };
    if (method === "item/tool/requestUserInput") return { answers: {} };
    throw new Error(`Not supported: ${method}`);
  }

  /** On Linux, Codex starts itself again inside its sandbox, so a confined turn must be able to read that program. */
  private async findSandboxProgram() {
    if (process.platform !== "linux") return "";
    const command = ["readlink", "/proc/1/exe"];
    const { sandboxPolicy } = POLICY.read;
    const { stdout } = (await this.request("command/exec", { command, sandboxPolicy }).catch(() => ({
      stdout: "",
    }))) as { stdout: string };
    if (!stdout.trim()) throw new HarnessError(CANNOT_CONFINE);
    return stdout.trim();
  }

  private async confinement(): Promise<Json> {
    this.sandboxProgram ??= this.findSandboxProgram();
    const program = await this.sandboxProgram;
    const filesystem = {
      ":root": "deny",
      ":minimal": "read",
      ":workspace_roots": { ".": "read" },
      ...(program ? { [program]: "read" } : {}),
    };
    return { [`permissions.${CONFINED}`]: { filesystem } };
  }

  private async openThread(turn: Turn, mcp: ReturnType<ToolAccess>): Promise<string> {
    const config: Json = {
      project_doc_max_bytes: 0,
      web_search: turn.web ? "live" : "disabled",
      ...Object.fromEntries(
        this.userServers.filter((n) => n !== "paper").map((n) => [`mcp_servers.${n}.enabled`, false]),
      ),
      ...(turn.tools.length
        ? {
            "mcp_servers.paper": {
              url: mcp.url,
              http_headers: { Authorization: `Bearer ${mcp.token}` },
              startup_timeout_sec: TOOLS_START_SECONDS,
              tool_timeout_sec: 45 * 60,
              enabled: true,
            },
          }
        : {}),
      ...(turn.confined ? await this.confinement() : {}),
    };
    const { sandbox, sandboxPolicy: _, ...approval } = POLICY[turn.access];
    const common = {
      cwd: turn.cwd,
      ...(turn.confined ? { permissions: CONFINED } : { sandbox }),
      ...approval,
      developerInstructions: turn.system,
      config,
      model: turn.model || undefined,
    };
    const opened = async (method: string, params: Json) => {
      const { thread, activePermissionProfile } = (await this.request(method, { ...params, ...common })) as Opened;
      if (turn.confined && activePermissionProfile?.id !== CONFINED) throw new HarnessError(CANNOT_CONFINE);
      this.loaded.add(thread.id);
      return thread.id;
    };
    if (!turn.resume) return opened("thread/start", {});
    const { session, branch, cursor } = turn.resume;
    const isLoaded = this.loaded.has(session);
    if (!branch && isLoaded && !turn.tools.length) return session;
    const copy = () => opened("thread/fork", { threadId: session, lastTurnId: cursor, excludeTurns: true });
    const goOn = () => opened("thread/resume", { threadId: session, excludeTurns: true });
    try {
      if (branch) return await copy();
      if (!isLoaded) return await goOn();
      // A thread in Codex's memory keeps its old tool settings. Codex loads it again when nobody follows it.
      let isReloaded = false;
      this.reloading.set(session, () => (isReloaded = true));
      await this.request("thread/unsubscribe", { threadId: session }).catch(() => {});
      await goOn().finally(() => this.reloading.delete(session));
      return isReloaded ? session : await copy();
    } catch (error) {
      throw new HarnessError((error as Error).message, true);
    }
  }

  /** A turn that starts before Codex has connected to the app's tools does not get them. */
  private async waitForTools(threadId: string, { signal }: Turn) {
    const { rpc } = this;
    if (!rpc) throw new HarnessError("Codex is not running.");
    const stopped = new Promise<undefined>((resolve) =>
      signal.addEventListener("abort", () => resolve(undefined), { once: true }),
    );
    const params = { threadId, serverName: "paper", detail: "toolsAndAuthOnly" };
    let why = "";
    try {
      // Codex answers this when the connection has succeeded or failed.
      const status = rpc.request("mcpServerStatus/list", params, this.toolsLimit);
      const answer = (await Promise.race([status, stopped])) as { data: ToolStatus[] } | undefined;
      if (!answer) return;
      const paper = answer.data.find((s) => s.name === "paper");
      const isConnected = paper?.runtimeStatus === undefined || paper.runtimeStatus === "connected";
      if (paper && isConnected && Object.keys(paper.tools).length) return;
      // Codex puts long names of its own code in brackets.
      why = paper?.toolsError?.replace(/ \[[^\]]*\]/g, "").slice(0, 300) ?? "";
    } catch (error) {
      if (this.rpc !== rpc) throw error;
      why = (error as Error).message;
    }
    throw new HarnessError(`Codex could not connect to the app's tools. Try again.\n\n${why}`.trim());
  }

  async run(turn: Turn) {
    const mcp = this.mcp(turn);
    this.turns++;
    try {
      await this.start();
      if (turn.signal.aborted) return;
      const threadId = await this.openThread(turn, mcp);
      if (turn.signal.aborted) return;
      if (turn.tools.length) await this.waitForTools(threadId, turn);
      if (turn.signal.aborted) return;
      turn.onSession(threadId);
      await this.runInThread(threadId, turn);
    } catch (error) {
      if (!turn.signal.aborted) throw error;
    } finally {
      mcp.close();
      this.turns--;
      this.retireIfStale();
    }
  }

  /** Codex ignores a stop that arrives before the turn has started. */
  private interrupt({ threadId, turnId }: Running) {
    this.rpc?.request("turn/interrupt", { threadId, turnId }, this.stopLimit).catch(() => {});
  }

  private async runInThread(threadId: string, turn: Turn) {
    let end: Running["end"] = () => {};
    const finished = new Promise<void>((resolve, reject) => {
      end = (error) => (error ? reject(error) : resolve());
    });
    finished.catch(() => {});
    let setNamed = () => {};
    const named = new Promise<void>((resolve) => (setNamed = resolve));
    const r: Running = {
      threadId,
      turn,
      turnId: "",
      named,
      early: [],
      isStarted: false,
      isStuck: false,
      wrote: false,
      seen: new Set(),
      notes: new Map(),
      changes: new Map(),
      end,
    };
    this.running.set(threadId, r);

    const { sandbox: _, sandboxPolicy, ...approval } = POLICY[turn.access];
    let stopTimer: NodeJS.Timeout | undefined;
    const onAbort = () => {
      if (r.isStarted) this.interrupt(r);
      stopTimer = setTimeout(() => {
        r.isStuck = true;
        this.retireIfStale();
      }, this.stopLimit);
    };
    turn.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const { turn: begun } = (await this.request("turn/start", {
        threadId,
        input: [{ type: "text", text: turn.prompt }],
        ...approval,
        ...(turn.confined ? { permissions: CONFINED } : { sandboxPolicy }),
        model: turn.model || undefined,
        effort: turn.effort || undefined,
      })) as { turn: { id: string } };
      r.turnId = begun.id;
      turn.onCursor(begun.id);
      for (const [method, params] of r.early) this.notice(method, params);
      setNamed();
      await finished;
    } finally {
      if (!r.wrote) for (const [id, note] of r.notes) this.text(r, id, note);
      setNamed();
      clearTimeout(stopTimer);
      turn.signal.removeEventListener("abort", onAbort);
      this.running.delete(threadId);
    }
  }
}
