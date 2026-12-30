import type { ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import type { CanUseTool, Options, SDKUserMessage, SpawnedProcess } from "@anthropic-ai/claude-agent-sdk";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import type { HarnessStatus } from "../../model.ts";
import { ACCESS_LEVELS } from "../../model.ts";
import { runTool } from "../team/tools.ts";
import { agentEnv, exited, findProgram, spawnAgent, stopGroup, versionOf } from "./process.ts";
import type { Harness, Turn } from "./types.ts";
import { APP_FILES, HarnessError, shown, simpleCommand } from "./types.ts";

const LONG = 45 * 60_000; // ask_teammate can take minutes, and Claude's own limit is one minute.
const NAMES: Record<string, string> = {
  Read: "Reading",
  Glob: "Looking for files",
  Grep: "Searching files",
  Write: "Writing",
  Edit: "Editing",
  Bash: "Running a command",
  WebSearch: "Searching the web",
  WebFetch: "Reading a web page",
};
const REQUESTS: Record<string, string> = {
  Read: "Read this file",
  Glob: "Look for files",
  Grep: "Search files",
  Write: "Write this file",
  Edit: "Edit this file",
  Bash: "Run a command",
};

function detailOf(name: string, args: Record<string, unknown>, blockedPath: string | undefined) {
  if (name === "Bash") return String(args.command ?? "");
  const path = blockedPath ?? args.file_path;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const lines = (mark: string, value: unknown) =>
    text(value) && shown(`${mark}${text(value).replaceAll("\n", `\n${mark}`)}`);
  const change = [
    args.replace_all === true && "Everywhere in the file:",
    lines("-", args.old_string),
    lines("+", args.new_string),
  ];
  const parts = [text(path), shown(text(args.content)), change.filter(Boolean).join("\n")];
  return parts.filter(Boolean).join("\n\n") || shown(JSON.stringify(args));
}

function explain(text: string) {
  if (/no conversation found|session.{0,40}not found|no message found|message.{0,60}not found/i.test(text))
    return new HarnessError(text, true);
  if (/log ?in|authenticat|credential|api key|unauthorized|401/i.test(text))
    return new HarnessError(
      `Claude Code is not signed in. Run \`claude\` in a terminal, sign in, and try again.\n\n${text}`,
    );
  return new HarnessError(text || "Claude Code stopped without an answer.");
}

export class Claude implements Harness {
  readonly id = "claude";
  readonly name = "Claude Code";
  readonly access = ACCESS_LEVELS;
  readonly hint = "Install it from https://claude.com/product/claude-code, then run `claude` once to sign in.";

  find() {
    return findProgram("claude", process.env.RPP_CLAUDE_PATH);
  }

  async check(signal: AbortSignal): Promise<HarnessStatus> {
    const version = await versionOf(this.find() ?? "", signal);
    if (!version)
      throw new HarnessError("Claude Code is installed but does not start. Run `claude` in a terminal to see why.");
    return {
      version,
      models: ["opus", "sonnet", "haiku", "fable"].map((m) => ({
        id: m,
        name: `Claude ${m[0]?.toUpperCase()}${m.slice(1)} (latest)`,
      })),
    };
  }

  reset() {}
  stop() {}

  async run(turn: Turn) {
    const path = this.find();
    if (!path)
      throw new HarnessError(
        "Claude Code is not installed. Install it, or pick another harness for this role in Team.",
      );
    let child: ChildProcess | undefined;
    let stderr = "";
    let finish = () => {};
    const over = new Promise<void>((resolve) => (finish = resolve));
    async function* input(): AsyncGenerator<SDKUserMessage> {
      yield { type: "user", message: { role: "user", content: turn.prompt }, parent_tool_use_id: null };
      await over;
    }
    const { home } = turn.context.store;
    const confinement = {
      blockReadsOutsideWorkingDirectories: true,
      // The author's settings can add folders that hold this one.
      workingDirectoriesExclude: [...new Set([home, realpathSync(home)])],
    };
    const write = turn.access !== "read";
    const files = ["Read", "Glob", "Grep"];
    const web = turn.web ? ["WebSearch", "WebFetch"] : [];
    const canUseTool: CanUseTool = async (name, args, { suggestions: _s, blockedPath }) => {
      if (name.startsWith("mcp__paper__") || web.includes(name)) return { behavior: "allow", updatedInput: args };
      if (turn.confined) return { behavior: "deny", message: "You work only with the files in your folder." };
      const command = name === "Bash" ? String(args.command ?? "") : "";
      const ok = await turn.approve({
        title: `${REQUESTS[name] ?? `Use ${name}`}${blockedPath ? " outside the project" : ""}`,
        detail: detailOf(name, args, blockedPath),
        always: command && !blockedPath ? simpleCommand(command) : undefined,
      });
      return ok
        ? { behavior: "allow", updatedInput: args }
        : {
            behavior: "deny",
            message: "The author said no. Do not try another way. Continue without it, or ask them.",
          };
    };
    const options: Options = {
      cwd: turn.cwd,
      pathToClaudeCodeExecutable: path,
      spawnClaudeCodeProcess: (o) => {
        child = spawnAgent(o.command, o.args, {
          cwd: o.cwd,
          env: o.env,
          signal: o.signal,
          onStderr: (t) => (stderr = (stderr + t).slice(-4000)),
        });
        return child as unknown as SpawnedProcess;
      },
      env: agentEnv({
        MCP_TOOL_TIMEOUT: String(LONG),
        CLAUDE_CODE_STREAM_CLOSE_TIMEOUT: String(LONG),
        ENABLE_CLAUDEAI_MCP_SERVERS: "false",
        CLAUDE_CODE_AUTO_CONNECT_IDE: "0",
        CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
      }),
      settingSources: ["user"],
      settings: {
        disableAllHooks: true,
        autoMemoryEnabled: false,
        permissions: { deny: APP_FILES.map((path) => `Edit(./${path})`), ...(turn.confined ? confinement : {}) },
      },
      settingsDelivery: "argv",
      strictMcpConfig: true,
      mcpServers: turn.tools.length
        ? {
            paper: createSdkMcpServer({
              name: "paper",
              version: "1.0.0",
              alwaysLoad: true,
              tools: turn.tools.map((t) =>
                tool(
                  t.name,
                  t.description,
                  t.schema,
                  (args) => runTool(t, args as Record<string, unknown>, turn.context),
                  { annotations: { readOnlyHint: t.readOnly } },
                ),
              ),
            }),
          }
        : {},
      tools: write ? [...files, "Write", "Edit", "Bash", ...web] : [...files, ...web],
      permissionMode: (
        { read: "default", ask: "default", edits: "acceptEdits", auto: "auto", full: "bypassPermissions" } as const
      )[turn.access],
      ...(turn.access === "full" ? { allowDangerouslySkipPermissions: true } : {}),
      ...(turn.access === "full" ? {} : { canUseTool }),
      systemPrompt: write ? { type: "preset", preset: "claude_code", append: turn.system } : turn.system,
      includePartialMessages: true,
      ...(turn.model ? { model: turn.model } : {}),
      ...(turn.effort ? { effort: turn.effort as NonNullable<Options["effort"]> } : {}),
      ...(turn.resume
        ? {
            resume: turn.resume.session,
            ...(turn.resume.branch
              ? { forkSession: true, ...(turn.resume.cursor ? { resumeSessionAt: turn.resume.cursor } : {}) }
              : {}),
          }
        : {}),
    };

    let started = false;
    let wrote = false;
    const q = query({ prompt: input(), options });
    const stop = () => {
      void q.interrupt().catch(() => {});
      setTimeout(() => {
        finish();
        if (child) stopGroup(child);
      }, 5000).unref();
    };
    turn.signal.addEventListener("abort", stop, { once: true });
    try {
      for await (const m of q) {
        if ("session_id" in m && m.session_id && !started) {
          started = true;
          turn.onSession(m.session_id);
        }
        if ((m.type === "assistant" || m.type === "user") && m.parent_tool_use_id === null && m.uuid)
          turn.onCursor(m.uuid);
        if (m.type === "stream_event" && m.parent_tool_use_id === null) {
          const e = m.event;
          if (e.type === "content_block_start" && e.content_block.type === "text" && wrote) turn.onText("\n\n");
          if (e.type === "content_block_start" && e.content_block.type === "tool_use")
            turn.onActivity(NAMES[e.content_block.name] ?? "Working");
          if (e.type === "content_block_delta" && e.delta.type === "text_delta") {
            wrote = true;
            turn.onText(e.delta.text);
          }
        }
        if (m.type === "result") {
          finish();
          // Claude can report "success" for a failed call, so look at is_error as well.
          if ((m.is_error || m.subtype !== "success") && !turn.signal.aborted)
            throw explain("result" in m ? m.result : m.errors.join("\n"));
          if (!wrote && "result" in m && m.result) turn.onText(m.result);
          break;
        }
      }
    } catch (error) {
      if (turn.signal.aborted) return;
      throw error instanceof HarnessError ? error : explain(`${(error as Error).message}\n${stderr}`.trim());
    } finally {
      finish();
      turn.signal.removeEventListener("abort", stop);
      q.close();
      if (child) await exited(child);
    }
  }
}
