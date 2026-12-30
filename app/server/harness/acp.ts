import type { ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import type { Access, HarnessId, HarnessStatus } from "../../model.ts";
import type { Json } from "./jsonrpc.ts";
import { JsonRpc } from "./jsonrpc.ts";
import { agentEnv, exited, findProgram, spawnAgent, stopGroup, versionOf } from "./process.ts";
import type { ApprovalRequest, Harness, ToolAccess, Turn } from "./types.ts";
import { HarnessError, shown, simpleCommand } from "./types.ts";

const START_LIMIT = 60_000;
const REQUEST_LIMIT = 120_000;
const MODE_LIMIT = 10_000;
const STOP_LIMIT = 5000;
const TOOLS_LIMIT = 60_000;

/** What differs between agents that speak the Agent Client Protocol. See docs/adding-an-agent.md. */
export interface AcpProfile {
  readonly id: HarnessId;
  readonly name: string;
  readonly hint: string;
  readonly signIn: string;
  readonly access: readonly Access[];
  /** The oldest version that keeps to the permissions, such as "3.14". */
  readonly oldest?: string;
  /** Whether it can be kept from reading outside its folder. */
  readonly canConfine?: boolean;
  /** Continuing a conversation keeps its last model, so "Default model" needs a name. */
  readonly defaultModel?: string;
  readonly program: string;
  /** The environment variable that names another program to run. */
  readonly pathVariable: string;
  readonly env?: Record<string, string>;
  check(path: string, signal: AbortSignal): Promise<HarnessStatus>;
  setUp(turn: Turn): AcpSetup;
  /** Answers a request that the author need not see, such as one for the app's own tools. */
  decide?(request: PermissionRequest, turn: Turn, approvedCalls: ReadonlySet<string>): boolean | undefined;
  /** What a notice says about the connection to the app's tools, if anything. Without this, the app does not wait for it. */
  areToolsReady?(method: string, params: Json): boolean | undefined;
  /** The agent's name for this point in the conversation, if the update has one. */
  cursorOf?(update: Json): string | undefined;
  /** How to branch right after the turn with this cursor. Without it, a branch starts from the written conversation. */
  forkAt?(cursor: string): Json;
}

export interface AcpSetup {
  args: string[];
  /** The agent must confirm this mode and these options before it gets a prompt. */
  mode: string;
  options?: Record<string, string>;
  /** Goes before the prompt, for an agent without another place for instructions. */
  preface?: string;
}

export interface ToolCall extends Json {
  toolCallId: string;
  title?: string;
  kind?: string;
  rawInput?: Json;
  locations?: { path: string }[];
}
export interface PermissionRequest extends Json {
  toolCall: ToolCall;
  options: { optionId: string; kind: string }[];
  _meta?: Json;
}

interface Option {
  id: string;
  category?: string;
  currentValue: string;
  options?: { value: string }[];
}
interface SessionState {
  modes?: { currentModeId: string; availableModes: { id: string }[] };
  configOptions?: Option[];
}
interface Capabilities {
  loadSession?: boolean;
  mcpCapabilities?: { http?: boolean };
  sessionCapabilities?: { list?: Json; fork?: Json };
}

const ACTIVITIES: Record<string, string> = {
  read: "Reading",
  edit: "Editing",
  delete: "Editing",
  move: "Editing",
  search: "Searching files",
  execute: "Running a command",
  fetch: "Reading a web page",
};
const REQUESTS: Record<string, string> = {
  read: "Read files",
  edit: "Change files",
  delete: "Delete files",
  move: "Move files",
  execute: "Run a command",
  fetch: "Open a web page",
};

function describe(call: ToolCall): ApprovalRequest {
  const { command, ...input } = call.rawInput ?? {};
  if (typeof command === "string") return { title: "Run a command", detail: command, always: simpleCommand(command) };
  const paths = (call.locations ?? []).map((l) => l.path);
  const values = Object.entries(input).map(([name, value]) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return /(path|file)$/i.test(name) && paths.includes(text) ? "" : `${name}: ${shown(text)}`;
  });
  return {
    title: REQUESTS[call.kind ?? ""] ?? call.title ?? "Use a tool",
    detail: [...paths, ...values].filter(Boolean).join("\n") || (call.title ?? ""),
  };
}

function isAtLeast(version: string, oldest: string) {
  const [major = 0, minor = 0] = /\d+\.\d+/.exec(version)?.[0].split(".").map(Number) ?? [];
  const [wantedMajor = 0, wantedMinor = 0] = oldest.split(".").map(Number);
  return major > wantedMajor || (major === wantedMajor && minor >= wantedMinor);
}

/** One process of the agent, for one turn. */
class Session {
  readonly child: ChildProcess;
  readonly rpc: JsonRpc;
  private readonly profile: AcpProfile;
  private readonly turn: Turn;
  private readonly setup: AcpSetup;
  private readonly modeLimit: number;
  private id = "";
  private mode = "";
  private areToolsReady = false;
  private noticed = () => {};
  private options: Option[] = [];
  private isPrompted = false;
  private hasText = false;
  private isNewText = false;
  private stderr = "";
  private calls = new Map<string, ToolCall>();
  private approved = new Set<string>();

  constructor(profile: AcpProfile, path: string, turn: Turn, modeLimit: number) {
    this.profile = profile;
    this.modeLimit = modeLimit;
    this.turn = turn;
    this.setup = profile.setUp(turn);
    this.child = spawnAgent(path, this.setup.args, {
      cwd: turn.cwd,
      env: agentEnv(profile.env),
      onStderr: (t) => (this.stderr = (this.stderr + t).slice(-2000)),
    });
    this.rpc = new JsonRpc(this.child, {
      name: profile.name,
      envelope: { jsonrpc: "2.0" },
      onNotice: (method, params) => {
        try {
          this.notice(method, params);
        } catch (error) {
          this.fail(new HarnessError(`${profile.name} sent something the app does not understand. ${String(error)}`));
        }
      },
      onRequest: (method, params) => {
        if (method === "session/request_permission") return this.permit(params as PermissionRequest);
        return Promise.reject(new Error(`Not supported: ${method}`));
      },
    });
    const gone = (why: string) => this.rpc.close(new HarnessError(`${why} ${this.stderr}`.trim()));
    this.child.once("error", (e) => gone(e.message));
    this.child.once("exit", () => gone(`${profile.name} closed unexpectedly.`));
  }

  private fail(error: HarnessError) {
    this.rpc.close(error);
    stopGroup(this.child);
  }

  private notice(method: string, params: Json) {
    this.areToolsReady = this.profile.areToolsReady?.(method, params) ?? this.areToolsReady;
    if (method === "session/update" && params.sessionId === this.id) this.update(params.update as Json);
    this.noticed();
  }

  private request(method: string, params: Json) {
    return this.rpc.request(method, params, REQUEST_LIMIT);
  }

  async run(mcp: ReturnType<ToolAccess>) {
    const { turn, profile, setup } = this;
    const { agentCapabilities = {} } = (await this.rpc.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "research-paper-planner", version: "0.1.0" },
      },
      START_LIMIT,
    )) as { agentCapabilities?: Capabilities };
    await this.open(agentCapabilities, mcp);
    await this.confirmMode();
    await this.setOptions();
    // Kiro would take the prompt before its tools are connected, and then answer without them.
    if (turn.tools.length && profile.areToolsReady) {
      const problem = new HarnessError(`${profile.name} could not connect to the app's tools. Try again.`);
      await this.waitUntil(() => this.areToolsReady, TOOLS_LIMIT, problem);
    }
    if (turn.signal.aborted) return;
    // It may have changed since, while the app waited for something else.
    if (!this.isSafe()) throw this.notConfirmed();
    turn.onSession(this.id);
    this.isPrompted = true;
    const text = setup.preface ? `${setup.preface}\n\n${turn.prompt}` : turn.prompt;
    const { stopReason } = (await this.rpc.request("session/prompt", {
      sessionId: this.id,
      prompt: [{ type: "text", text }],
    })) as { stopReason: string };
    if (stopReason === "refusal") throw new HarnessError(`${profile.name} declined to answer.`);
  }

  stop() {
    if (!this.isPrompted) return stopGroup(this.child);
    this.rpc.notify("session/cancel", { sessionId: this.id });
    setTimeout(() => stopGroup(this.child), STOP_LIMIT).unref();
  }

  async end() {
    this.child.stdin?.end();
    await exited(this.child);
  }

  private async open(can: Capabilities, mcp: ReturnType<ToolAccess>) {
    const { turn, profile } = this;
    if (turn.tools.length && !can.mcpCapabilities?.http)
      throw new HarnessError(`This version of ${profile.name} cannot use the app's tools. Update it, then try again.`);
    const headers = [{ name: "Authorization", value: `Bearer ${mcp.token}` }];
    const place = {
      cwd: turn.cwd,
      mcpServers: turn.tools.length ? [{ type: "http", name: "paper", url: mcp.url, headers }] : [],
    };
    if (!turn.resume) {
      const created = (await this.request("session/new", place)) as SessionState & { sessionId: string };
      this.id = created.sessionId;
      return this.take(created);
    }

    const { session, branch, cursor } = turn.resume;
    const lost = (why: string) => new HarnessError(`${profile.name} ${why}.`, true);
    if (!(await this.hasSession(session, can))) throw lost("no longer has this conversation");
    if (!can.loadSession) throw lost("cannot continue a conversation");
    this.id = session;
    if (branch) {
      if (!can.sessionCapabilities?.fork || !profile.forkAt || !cursor) throw lost("cannot branch this conversation");
      const params = { sessionId: session, ...place, ...profile.forkAt(cursor) };
      this.id = ((await this.request("session/fork", params)) as { sessionId: string }).sessionId;
    }
    // Kiro says which modes a branch has only when it is loaded.
    this.take((await this.request("session/load", { sessionId: this.id, ...place })) as SessionState);
  }

  /** An agent may answer a request for an unknown conversation with a new, empty one, so look first. */
  private async hasSession(id: string, can: Capabilities) {
    if (!can.sessionCapabilities?.list) return false;
    let cursor: string | undefined;
    do {
      const page = (await this.request("session/list", { cwd: this.turn.cwd, cursor })) as {
        sessions: { sessionId: string }[];
        nextCursor?: string;
      };
      if (page.sessions.some((s) => s.sessionId === id)) return true;
      cursor = page.nextCursor;
    } while (cursor);
    return false;
  }

  private take(state: SessionState) {
    if (state.configOptions) this.options = state.configOptions;
    if (state.modes) this.mode = state.modes.currentModeId;
    // Some agents accept a mode they do not have, and carry on in the old one.
    if (!state.modes?.availableModes.some((m) => m.id === this.setup.mode)) throw this.notConfirmed();
  }

  private isSafe() {
    const options = Object.entries(this.setup.options ?? {});
    return this.mode === this.setup.mode && options.every(([id, value]) => this.findOption(id)?.currentValue === value);
  }

  private findOption(name: string) {
    return this.options.find((o) => o.category === name || o.id === name);
  }

  private notConfirmed(what = "permissions") {
    return new HarnessError(
      `${this.profile.name} did not confirm its ${what}, so the app did not send your message. Update ${this.profile.name}, or choose another agent.`,
    );
  }

  private async confirmMode() {
    // A continued conversation keeps the permissions it had before.
    await this.request("session/set_mode", { sessionId: this.id, modeId: this.setup.mode });
    await this.waitUntil(() => this.mode === this.setup.mode, this.modeLimit, this.notConfirmed());
  }

  /** The agent reports some changes only in a notice. */
  private async waitUntil(isDone: () => boolean, limit: number, problem: HarnessError) {
    if (isDone()) return;
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        reject(problem);
      };
      const timer = setTimeout(fail, limit);
      this.child.once("exit", fail);
      this.noticed = () => {
        if (!isDone()) return;
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private async setOption(id: string, value: string) {
    const { configOptions } = (await this.request("session/set_config_option", {
      sessionId: this.id,
      configId: id,
      value,
    })) as SessionState;
    if (configOptions) this.options = configOptions;
    if (this.findOption(id)?.currentValue !== value) throw this.notConfirmed(`setting "${id}"`);
  }

  private async setOptions() {
    const { effort } = this.turn;
    const modelOption = this.findOption("model");
    const usual = modelOption?.options?.find((o) => o.value === this.profile.defaultModel)?.value;
    const model = this.turn.model || usual;
    if (modelOption && model) await this.setOption(modelOption.id, model);
    const effortOption = this.findOption("thought_level");
    if (effort && effortOption?.options?.some((o) => o.value === effort)) await this.setOption(effortOption.id, effort);
    for (const [id, value] of Object.entries(this.setup.options ?? {})) await this.setOption(id, value);
  }

  private update(update: Json) {
    const { turn, profile } = this;
    if (update.sessionUpdate === "current_mode_update") this.mode = String(update.currentModeId);
    if (update.sessionUpdate === "config_option_update") {
      this.options = update.configOptions as Option[];
      const mode = this.options.find((o) => o.category === "mode")?.currentValue;
      if (mode) this.mode = mode;
    }
    // Before the prompt, the agent repeats the earlier conversation.
    if (!this.isPrompted) return;
    if (!this.isSafe()) {
      this.fail(new HarnessError(`${profile.name} changed its own permissions, so the app stopped it.`));
      return;
    }
    const cursor = profile.cursorOf?.(update);
    if (cursor) turn.onCursor(cursor);
    if (update.sessionUpdate === "agent_message_chunk") {
      const { text } = update.content as { text?: string };
      if (!text) return;
      if (this.hasText && this.isNewText) turn.onText("\n\n");
      this.hasText = true;
      this.isNewText = false;
      turn.onText(text);
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const call = this.remember(update as ToolCall);
      this.isNewText = true;
      if (update.sessionUpdate === "tool_call") turn.onActivity(ACTIVITIES[call.kind ?? ""] ?? "Working");
    }
  }

  private remember(change: ToolCall) {
    const call = { ...this.calls.get(change.toolCallId), ...change };
    this.calls.set(change.toolCallId, call);
    return call;
  }

  private async permit(request: PermissionRequest) {
    const isAllowed = this.isPrompted && request.sessionId === this.id && (await this.decide(request));
    // An "always" answer would outlive this turn and its permissions, so it is never given.
    const answer = request.options.find((o) => o.kind === (isAllowed ? "allow_once" : "reject_once"));
    if (!answer || this.turn.signal.aborted) return { outcome: { outcome: "cancelled" } };
    if (isAllowed) this.approved.add(request.toolCall.toolCallId);
    return { outcome: { outcome: "selected", optionId: answer.optionId } };
  }

  private async decide(request: PermissionRequest) {
    const { turn, profile } = this;
    if (turn.confined) return false;
    const call = { ...this.calls.get(request.toolCall.toolCallId), ...request.toolCall };
    const known = profile.decide?.({ ...request, toolCall: call }, turn, this.approved);
    if (known !== undefined) return known;
    if (turn.access === "read") return false;
    if (turn.access === "full") return true;
    return turn.approve(describe(call));
  }
}

export class Acp implements Harness {
  readonly id;
  readonly name;
  readonly hint;
  readonly access;
  private readonly profile: AcpProfile;
  private readonly mcp: ToolAccess;
  private readonly modeLimit: number;

  constructor(profile: AcpProfile, mcp: ToolAccess, modeLimit = MODE_LIMIT) {
    this.profile = profile;
    this.mcp = mcp;
    this.modeLimit = modeLimit;
    this.id = profile.id;
    this.name = profile.name;
    this.hint = profile.hint;
    this.access = profile.access;
  }

  find() {
    return findProgram(this.profile.program, process.env[this.profile.pathVariable]);
  }

  check(signal: AbortSignal) {
    return this.profile.check(this.find() ?? "", signal);
  }

  reset() {}
  stop() {}

  async run(turn: Turn) {
    const path = this.find();
    if (!path) throw new HarnessError(`${this.name} is not installed. ${this.hint}`);
    let mcp: ReturnType<ToolAccess> | undefined;
    let session: Session | undefined;
    const onAbort = () => session?.stop();
    try {
      await this.refuseUnsafe(path, turn);
      mcp = this.mcp(turn);
      // Permissions are about real paths, and the folder's own path can hold a link.
      session = new Session(this.profile, path, { ...turn, cwd: realpathSync(turn.cwd) }, this.modeLimit);
      turn.signal.addEventListener("abort", onAbort, { once: true });
      if (turn.signal.aborted) onAbort();
      await session.run(mcp);
    } catch (error) {
      if (!turn.signal.aborted) throw this.explain(error as Error);
    } finally {
      turn.signal.removeEventListener("abort", onAbort);
      await session?.end();
      mcp?.close();
    }
  }

  private async refuseUnsafe(path: string, turn: Turn) {
    const { name, oldest, canConfine, access, env } = this.profile;
    if (!access.includes(turn.access) || (turn.confined && turn.access !== "read"))
      throw new HarnessError(`${name} cannot work with this permission. Choose another one.`);
    if (turn.confined && !canConfine)
      throw new HarnessError(`${name} cannot be kept inside the folder of a review. Choose another agent.`);
    if (oldest && !isAtLeast(await versionOf(path, turn.signal, agentEnv(env)), oldest))
      throw new HarnessError(`The app needs ${name} ${oldest} or later. Update it, then try again.`);
  }

  private explain(error: Error) {
    if (!/not (logged|signed) in|log ?in|authentication required|unauthorized|401/i.test(error.message)) return error;
    return new HarnessError(`${this.name} is not signed in. ${this.profile.signIn}\n\n${error.message}`);
  }
}
