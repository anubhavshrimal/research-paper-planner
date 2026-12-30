#!/usr/bin/env node
// Stands in for `codex app-server`. The last line of the prompt says what happens in a turn, and every frame it gets is written to RPP_FAKE_LOG.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = Record<string, unknown>;
interface Frame {
  id?: number;
  method?: string;
  params?: Json;
  result?: Json;
}

const mode = process.env.RPP_FAKE_MODE;
if (process.argv[2] === "--version") {
  console.log("codex-cli 1.2.3");
  process.exit(0);
}

if (process.env.RPP_FAKE_LOG)
  appendFileSync(process.env.RPP_FAKE_LOG, `${JSON.stringify({ started: "codex", pid: process.pid })}\n`);

const send = (frame: Json) => process.stdout.write(`${JSON.stringify(frame)}\n`);
const notify = (method: string, params: Json) => send({ method, params });
const asked = new Map<number, (result: Json) => void>();
let lastId = 0;
const ask = (method: string, params: Json) =>
  new Promise<Json>((resolve) => {
    asked.set(++lastId, resolve);
    send({ id: lastId, method, params });
  });

const toolServers = new Map<string, { url: string; http_headers: Record<string, string> }>();
/** Codex connects to the tools of a thread after it opens the thread. It leaves them out of a turn that starts before. */
const connecting = new Map<string, Promise<void>>();
const connected = new Set<string>();
function connect(threadId: string) {
  const status = (state: string) =>
    notify("mcpServer/startupStatus/updated", { threadId, name: "paper", status: state, error: null });
  connected.delete(threadId);
  status("starting");
  const done = new Promise<void>((resolve) => setTimeout(resolve, 30)).then(() => {
    if (mode !== "broken tools") connected.add(threadId);
    setImmediate(status, mode === "broken tools" ? "failed" : "ready");
  });
  connecting.set(threadId, done);
}
const TOOLS_ERROR = `MCP startup failed: Send message error Transport [${"codex_rmcp_client::".repeat(20)}] error: HTTP 500`;
async function toolStatus(threadId: string) {
  await connecting.get(threadId);
  if (mode === "unsure tools")
    return { data: [{ name: "paper", runtimeStatus: null, tools: { show: {} }, toolsError: null }] };
  const paper = connected.has(threadId)
    ? { name: "paper", runtimeStatus: "connected", tools: { show: {} }, toolsError: null }
    : { name: "paper", runtimeStatus: "failed", tools: {}, toolsError: TOOLS_ERROR };
  return { data: [paper] };
}

async function showPage(threadId: string) {
  const { url = "", http_headers = {} } = toolServers.get(threadId) ?? {};
  const params = { name: "show", arguments: { title: "Page", html: "<p>hi</p>" } };
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params });
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...http_headers }, body });
}

let threads = 0;
let turns = 0;
const started = new Set<string>();
async function runTurn(threadId: string, turnId: string, prompt: string, hasTools: boolean) {
  const say = (itemId: string, delta: string) => notify("item/agentMessage/delta", { threadId, turnId, itemId, delta });
  const end = (status: string, error?: Json) =>
    notify("turn/completed", { threadId, turn: { id: turnId, status, error } });
  const note = (id: string, phase = "commentary") =>
    notify("item/started", { threadId, turnId, item: { id, type: "agentMessage", text: "", phase } });
  const completed = (id: string, text: string, phase: string) =>
    notify("item/completed", { threadId, turnId, item: { id, type: "agentMessage", text, phase } });
  if (mode === "slow start") await new Promise((r) => setTimeout(r, 100));
  notify("turn/started", { threadId, turn: { id: turnId } });
  started.add(turnId);
  switch (prompt.split("\n").at(-1)) {
    case "talk":
      say("a", "Hel");
      say("a", "lo");
      notify("item/completed", { threadId, turnId, item: { id: "a", type: "agentMessage", text: "Hello" } });
      notify("item/started", { threadId, turnId, item: { id: "b", type: "webSearch" } });
      notify("item/completed", { threadId, turnId, item: { id: "c", type: "agentMessage", text: "Done." } });
      return end("completed");
    case "think aloud":
      note("n");
      say("n", "I will read ");
      say("n", "the story.");
      completed("n", "I will read the story.", "commentary");
      completed("m", "Now I compare.", "commentary");
      note("a", "final_answer");
      say("a", "The claim is too strong.");
      return end("completed");
    case "answer in a note":
      note("n");
      say("n", "The claim ");
      completed("n", "The claim is too strong.", "commentary");
      completed("a", "", "final_answer");
      return end("completed");
    case "change the label":
      note("n");
      say("n", "The claim is");
      completed("n", "The claim is too strong.", "final_answer");
      return end("completed");
    case "note and wait":
      note("n");
      return say("n", "The claim is");
    case "note and fail":
      note("n");
      say("n", "The claim is");
      return end("failed", { message: "overloaded" });
    case "run a command": {
      const { decision } = await ask("item/commandExecution/requestApproval", {
        threadId,
        turnId,
        itemId: "a",
        command: "make plots",
        reason: "It needs the network.",
      });
      say("b", String(decision));
      return end("completed");
    }
    case "arrange files": {
      const changes = [
        { path: "paper/new.tex", kind: { type: "add" }, diff: "Hello" },
        { path: "paper/old.tex", kind: { type: "delete" }, diff: "Bye" },
        { path: "paper/draft.tex", kind: { type: "update", move_path: "paper/results.tex" }, diff: "-a\n+b" },
        { path: "paper/a.tex", kind: { type: "update", move_path: "paper/b.tex" }, diff: "" },
      ];
      notify("item/started", { threadId, turnId, item: { id: "a", type: "fileChange", changes } });
      await ask("item/fileChange/requestApproval", { threadId, turnId, itemId: "a" });
      return end("completed");
    }
    case "change a file":
    case "change long files": {
      const isLong = prompt.endsWith("long files");
      const kind = { type: "update", move_path: null };
      const long = { path: "notes/long.md", kind, diff: "+".repeat(5000) };
      const changes = [...(isLong ? [long] : []), { path: "notes/a.md", kind, diff: "+hello" }];
      notify("item/started", { threadId, turnId, item: { id: "a", type: "fileChange", changes } });
      const { decision } = await ask("item/fileChange/requestApproval", { threadId, turnId, itemId: "a" });
      say("b", String(decision));
      return end("completed");
    }
    case "use other tools": {
      const answers = await Promise.all(
        ["paper", "mail"].map((serverName) => ask("mcpServer/elicitation/request", { threadId, turnId, serverName })),
      );
      say("a", answers.map((a) => a.action).join(" "));
      return end("completed");
    }
    case "show a page":
      if (!hasTools) {
        say("a", "The show tool is unavailable.");
        return end("completed");
      }
      await showPage(threadId);
      say("a", "Shown.");
      return end("completed");
    case "hear an earlier turn": {
      const earlier = { threadId, turnId: "turn-0", itemId: "z" };
      notify("item/agentMessage/delta", { ...earlier, delta: "Old text" });
      const { decision } = await ask("item/commandExecution/requestApproval", { ...earlier, command: "rm notes" });
      notify("turn/completed", { threadId, turn: { id: "turn-0", status: "failed", error: { message: "Old error" } } });
      say("a", `The old one was told: ${decision}`);
      return end("completed");
    }
    case "wait":
      return say("a", "Waiting");
    case "fail":
      return end("failed", { message: "401 Unauthorized" });
    case "crash":
      process.stderr.write("out of memory", () => process.exit(1));
  }
}

const loaded = new Set<string>();
const unfollowed = new Set<string>();
function opened(id: string, { permissions, config }: Json) {
  const tools = (config as Json | undefined)?.["mcp_servers.paper"];
  // As in Codex, a thread in memory keeps the tools it was opened with.
  if (tools && !loaded.has(id)) {
    toolServers.set(id, tools as { url: string; http_headers: Record<string, string> });
    connect(id);
  }
  loaded.add(id);
  return {
    thread: { id },
    activePermissionProfile: permissions && mode !== "no profiles" ? { id: permissions } : null,
  };
}

function answer(id: number, method: string, params: Json): Json | undefined {
  switch (method) {
    case "initialize":
      return mode === "silent" ? undefined : {};
    case "config/read":
      return { config: { mcp_servers: { mail: {} } } };
    case "model/list":
      if (mode === "no models") return undefined;
      return {
        data: [
          { model: "big", displayName: "Big", hidden: false },
          { model: "old", displayName: "Old", hidden: true },
        ],
      };
    case "thread/start":
      if (mode === "slow thread") {
        setTimeout(() => send({ id, result: { thread: { id: "thread-slow" } } }), 100);
        return undefined;
      }
      if (mode === "broken thread") throw new Error("no thread today");
      return opened(`thread-${process.pid}-${++threads}`, params);
    case "thread/fork":
      return opened(`thread-${process.pid}-${++threads}`, params);
    case "thread/resume":
      if (params.threadId === "gone") throw new Error("no rollout found");
      if (unfollowed.delete(String(params.threadId)) && mode !== "keeps threads") {
        loaded.delete(String(params.threadId));
        notify("thread/status/changed", { threadId: params.threadId, status: { type: "notLoaded" } });
      }
      return opened(String(params.threadId), params);
    case "thread/unsubscribe":
      if (mode === "no unsubscribe") throw new Error("Unknown method");
      if (mode === "unloads at once") {
        loaded.delete(String(params.threadId));
        notify("thread/closed", { threadId: params.threadId });
        return { status: "unsubscribed" };
      }
      unfollowed.add(String(params.threadId));
      return { status: "unsubscribed" };
    case "mcpServerStatus/list":
      if (mode === "silent tools") return undefined;
      void toolStatus(String(params.threadId)).then((result) => send({ id, result }));
      return undefined;
    case "command/exec":
      if (mode === "no sandbox") throw new Error("Unknown method");
      return { exitCode: 0, stdout: "/opt/codex\n", stderr: "" };
    case "turn/start": {
      const turnId = `turn-${++turns}`;
      const [{ text }] = params.input as [{ text: string }];
      const threadId = String(params.threadId);
      const hasTools = connected.has(threadId);
      setImmediate(() => void runTurn(threadId, turnId, text, hasTools));
      return { turn: { id: turnId } };
    }
    case "turn/interrupt":
      if (mode === "deaf" || !started.has(String(params.turnId))) return {};
      notify("turn/completed", { threadId: params.threadId, turn: { id: params.turnId, status: "interrupted" } });
      return {};
  }
  throw new Error(`Unknown method ${method}`);
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (process.env.RPP_FAKE_LOG) appendFileSync(process.env.RPP_FAKE_LOG, `${line}\n`);
  const { id, method, params = {}, result = {} } = JSON.parse(line) as Frame;
  if (id === undefined) return;
  if (!method) {
    asked.get(id)?.(result);
    return;
  }
  try {
    const reply = answer(id, method, params);
    if (reply) send({ id, result: reply });
  } catch (error) {
    send({ id, error: { code: -32000, message: (error as Error).message } });
  }
});
