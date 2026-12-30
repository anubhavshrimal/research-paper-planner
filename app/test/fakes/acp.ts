#!/usr/bin/env node
// Stands in for an agent that speaks the Agent Client Protocol. It answers prompts with turns recorded from Kiro.
// Every frame it gets is written to RPP_FAKE_LOG, and its conversations are kept beside that file.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

type Json = Record<string, unknown>;
interface Frame {
  id?: number;
  method?: string;
  params?: Json;
  result?: Json;
}
interface Line {
  from: "app" | "agent";
  frame: Frame;
}

// It also notes which Kiro folder every command got.
const { RPP_FAKE_MODE: fault, RPP_FAKE_LOG: log = "", KIRO_HOME: home } = process.env;
const [command, ...args] = process.argv.slice(2);
if (log) appendFileSync(log, `${JSON.stringify({ command, args, home })}\n`);
if (command === "--version") {
  console.log(`kiro-cli ${fault === "is old" ? "3.9.2" : "3.14.0"}`);
  process.exit(0);
}
if (command === "whoami") {
  console.log(JSON.stringify({ account: fault === "signed out" ? null : {} }));
  process.exit(fault === "signed out" ? 1 : 0);
}
if (command === "chat") {
  console.log(JSON.stringify({ models: [{ model_id: "auto", model_name: "auto" }] }));
  process.exit(0);
}

const send = (frame: Json) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
const sessionsFile = `${log}.sessions`;
const sessions: Record<string, string> = existsSync(sessionsFile)
  ? (JSON.parse(readFileSync(sessionsFile, "utf8")) as Record<string, string>)
  : {};
const save = (id: string, mode: string) => {
  sessions[id] = mode;
  writeFileSync(sessionsFile, JSON.stringify(sessions));
};

const agents = join(home ?? "", "agents");
const modes = [
  "vibe",
  ...(home && existsSync(agents)
    ? readdirSync(agents).map((f) => f.replace(/\.md$/, ""))
    : ["default", "accept-edits"]),
];
const options: Record<string, string> = { model: "auto", effortLevel: "medium", memoryReflection: "on" };
const configOptions = () =>
  Object.entries(options).map(([id, currentValue]) => ({
    id,
    currentValue,
    ...(id === "model" ? { options: [{ value: "auto" }, { value: "big" }] } : {}),
    ...(id === "effortLevel" ? { category: "thought_level", options: [{ value: "low" }, { value: "high" }] } : {}),
  }));
const state = (id: string) => ({
  modes: {
    currentModeId: sessions[id],
    availableModes: (fault === "unknown mode" ? ["vibe"] : modes).map((m) => ({ id: m })),
  },
  configOptions: configOptions(),
});
const update = (sessionId: string, change: Json) =>
  send({ method: "session/update", params: { sessionId, update: change } });
const say = (sessionId: string, text: string, extra: Json = {}) =>
  update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text }, ...extra });

const recording = readFileSync(new URL("../recordings/kiro.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as Line);
const promptOf = ({ params }: Frame) => (params?.prompt as { text: string }[] | undefined)?.[0]?.text;

let hear: (frame: Frame) => void = () => {};
/** Plays the recorded turn. Where the app answers differently from the recording, the turn ends with that answer. */
async function play(sessionId: string, prompt: string, id: number) {
  const start = recording.findIndex(({ frame }) => frame.method === "session/prompt" && promptOf(frame) === prompt);
  if (start < 0) {
    say(sessionId, prompt);
    return send({ id, result: { stopReason: "end_turn" } });
  }
  const recordedId = recording[start]?.frame.id;
  for (const { from, frame } of recording.slice(start + 1)) {
    if (from === "app") {
      const heard = await new Promise<Frame>((resolve) => (hear = resolve));
      if (JSON.stringify(heard.result) !== JSON.stringify(frame.result) || heard.method !== frame.method) {
        say(sessionId, `The app said ${JSON.stringify(heard.result ?? heard.method)}`);
        return send({ id, result: { stopReason: "end_turn" } });
      }
    } else if (frame.id === recordedId && !frame.method) return send({ ...frame, id });
    else send({ ...frame, params: { ...frame.params, sessionId } });
  }
}

const EDIT = { toolCall: { toolCallId: "edit", kind: "edit", locations: [{ path: "paper/main.tex" }] } };

/** Asks for a permission, then ends the turn with the answer. */
function ask(sessionId: string, id: number, request: Json) {
  hear = ({ result }) => {
    say(sessionId, JSON.stringify(result));
    send({ id, result: { stopReason: "end_turn" } });
  };
  const options = [
    { optionId: "accept", kind: "allow_once" },
    { optionId: "always", kind: "allow_always" },
    { optionId: "reject", kind: "reject_once" },
  ];
  send({ id: 9, method: "session/request_permission", params: { sessionId, options, ...request } });
}

/** Like Kiro, it connects to the tools only after it has opened the conversation. */
function connect({ mcpServers }: Json) {
  const servers = (mcpServers as { name: string }[]).map(({ name }) => ({ name, status: "connected" }));
  setTimeout(() => {
    areToolsConnected = true;
    if (servers.length) send({ method: "_kiro/mcp/status", params: { servers } });
  }, 50);
}

let areToolsConnected = false;
let created = 0;
function answer(method: string, params: Json): Json {
  const id = String(params.sessionId ?? "");
  if (fault === "signed out" && method !== "initialize") throw new Error("Authentication required. Not logged in.");
  switch (method) {
    case "initialize":
      return {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          mcpCapabilities: { http: true },
          sessionCapabilities: { list: {}, fork: {} },
        },
      };
    case "session/new":
    case "session/fork": {
      const next = `session-${process.pid}-${++created}`;
      save(next, sessions[id] ?? "vibe");
      connect(params);
      return { sessionId: next, ...(method === "session/new" ? state(next) : {}) };
    }
    case "session/list": {
      const all = Object.keys(sessions).map((sessionId) => ({ sessionId }));
      return params.cursor ? { sessions: all } : { sessions: [], nextCursor: "2" };
    }
    case "session/load":
      // Like Kiro: an unknown conversation becomes a new one, and a known one keeps its earlier mode.
      if (!sessions[id]) save(id, "vibe");
      connect(params);
      say(id, "Something said earlier", { _meta: { kiro: { replay: true } } });
      return state(id);
    case "session/set_mode":
      if (fault === "asks early") ask(id, 0, EDIT);
      if (fault !== "keeps its mode") {
        save(id, String(params.modeId));
        update(id, { sessionUpdate: "current_mode_update", currentModeId: params.modeId });
      }
      return {};
    case "session/set_config_option":
      if (fault !== "keeps its memory" || params.configId !== "memoryReflection")
        options[String(params.configId)] = String(params.value);
      if (fault === "forgets its mode") update(id, { sessionUpdate: "current_mode_update", currentModeId: "vibe" });
      return { configOptions: configOptions() };
  }
  throw new Error(`Unknown method ${method}`);
}

createInterface({ input: process.stdin }).on("line", (line) => {
  appendFileSync(log, `${line}\n`);
  const frame = JSON.parse(line) as Frame;
  const { id, method, params = {} } = frame;
  if (!method || id === undefined) return hear(frame);
  if (method === "session/prompt") {
    const sessionId = String(params.sessionId);
    const prompt = promptOf(frame) ?? "";
    if (prompt === "change mode")
      return update(sessionId, { sessionUpdate: "current_mode_update", currentModeId: "vibe" });
    if (prompt === "are you connected?") return void play(sessionId, areToolsConnected ? "yes" : "no", id);
    if (prompt === "turn memory on")
      return update(sessionId, {
        sessionUpdate: "config_option_update",
        configOptions: [{ id: "memoryReflection", currentValue: "on" }],
      });
    if (prompt === "talk nonsense") return update(sessionId, { sessionUpdate: "config_option_update" });
    if (prompt === "change files unseen") {
      const files = [{ path: "/workspace/a.md", toolCallId: "unseen" }];
      const toolCall = { toolCallId: "batch", title: "Review changes" };
      return ask(sessionId, id, { toolCall, _meta: { kiro: { type: "turn_approval", files } } });
    }
    const [, edited] = /^edit (.*)$/.exec(prompt.split("\n").at(-1) ?? "") ?? [];
    if (edited) {
      return ask(sessionId, id, { toolCall: { toolCallId: "edit", kind: "edit", locations: [{ path: edited }] } });
    }
    if (prompt === "make a long edit") {
      const rawInput = { oldStr: "o".repeat(5000), newStr: "/paper/a.md" };
      return ask(sessionId, id, {
        toolCall: { toolCallId: "edit", kind: "edit", locations: [{ path: "/paper/a.md" }], rawInput },
      });
    }
    if (prompt === "offer only always")
      return ask(sessionId, id, { ...EDIT, options: [{ optionId: "always", kind: "allow_always" }] });
    if (prompt === "ask for another conversation") return ask(sessionId, id, { ...EDIT, sessionId: "other" });
    if (prompt === "use the mail server") {
      const mcpTool = { identity: { serverName: "mail" } };
      return ask(sessionId, id, { toolCall: { toolCallId: "mail", title: "paper" }, _meta: { kiro: { mcpTool } } });
    }
    if (prompt === "crash") return void process.stderr.write("out of memory", () => process.exit(1));
    return void play(sessionId, prompt, id);
  }
  try {
    send({ id, result: answer(method, params) });
  } catch (error) {
    send({ id, error: { code: -32000, message: (error as Error).message } });
  }
});
