#!/usr/bin/env node
// Stands in for `claude`. The last line of the prompt says what happens in a turn. How it was started and every frame it gets are written to RPP_FAKE_LOG.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = Record<string, unknown>;

const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("1.2.3 (Claude Code)");
  process.exit(0);
}
const log = (entry: Json) => {
  if (process.env.RPP_FAKE_LOG)
    appendFileSync(process.env.RPP_FAKE_LOG, `${JSON.stringify({ pid: process.pid, ...entry })}\n`);
};
const { CLAUDECODE, CLAUDE_CODE_DISABLE_CLAUDE_MDS } = process.env;
log({ started: "claude", args, cwd: process.cwd(), env: { CLAUDECODE, CLAUDE_CODE_DISABLE_CLAUDE_MDS } });

const resumed = args.find((a) => a.startsWith("--resume="))?.slice("--resume=".length);
const session = resumed && !args.includes("--fork-session") ? resumed : crypto.randomUUID();
const send = (frame: Json) => process.stdout.write(`${JSON.stringify(frame)}\n`);
const event = (body: Json) =>
  send({ session_id: session, uuid: crypto.randomUUID(), parent_tool_use_id: null, ...body });
const ask = (request: Json) => send({ type: "control_request", request_id: "ask", request });
const end = (text: string) => {
  event({
    type: "stream_event",
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
  });
  event({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
  event({ type: "result", subtype: "success", is_error: false, result: text });
};

function runTurn(prompt: string) {
  event({ type: "system", subtype: "init" });
  switch (prompt.split("\n").at(-1)) {
    case "run a command":
      return ask({ subtype: "can_use_tool", tool_name: "Bash", input: { command: "make plots" }, tool_use_id: "a" });
    case "edit a file": {
      const input = {
        file_path: "/paper/main.tex",
        old_string: "40 feedings.\r\n\\badmacro",
        new_string: "41 feedings.",
      };
      return ask({ subtype: "can_use_tool", tool_name: "Edit", input, tool_use_id: "a" });
    }
    case "replace long text everywhere": {
      const texts = { old_string: `${"o".repeat(5000)}OLD END`, new_string: `${"n".repeat(5000)}NEW END` };
      const input = { file_path: "/elsewhere/main.tex", ...texts, replace_all: true };
      return ask({
        subtype: "can_use_tool",
        tool_name: "Edit",
        input,
        blocked_path: "/elsewhere/main.tex",
        tool_use_id: "a",
      });
    }
    case "write a file": {
      const input = { file_path: "/paper/new.tex", content: "Hello" };
      return ask({ subtype: "can_use_tool", tool_name: "Write", input, tool_use_id: "a" });
    }
    case "show a page": {
      const params = { name: "show", arguments: { title: "Page", html: "<p>hi</p>" } };
      const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params };
      return ask({ subtype: "mcp_message", server_name: "paper", message });
    }
    case "wait":
      return;
    case "fail":
      return event({ type: "result", subtype: "success", is_error: true, result: "401 Unauthorized" });
    case "crash during a command":
      log({ command: spawn("sleep", ["600"], { stdio: "ignore" }).pid });
      return process.exit(1);
    case "crash":
      return process.stderr.write("out of memory", () => process.exit(1));
    default:
      return end("Hello");
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const frame = JSON.parse(line) as Json;
  log(frame);
  if (frame.type === "user") runTurn((frame.message as { content: string }).content);
  if (frame.type === "control_request") {
    send({ type: "control_response", response: { subtype: "success", request_id: frame.request_id, response: {} } });
    if ((frame.request as Json).subtype === "interrupt")
      event({ type: "result", subtype: "error_during_execution", is_error: true, errors: [] });
  }
  if (frame.type === "control_response") {
    const { behavior } = (frame.response as { response: Json }).response;
    end(behavior ? String(behavior) : "Shown.");
  }
});
