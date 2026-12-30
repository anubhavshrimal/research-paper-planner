// The whole app with the programs in test/fakes in place of Claude Code and Codex.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { Access, HarnessId } from "../../model.ts";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { goBack, tempHome } from "../helpers.ts";

type Json = Record<string, unknown>;
interface Entry {
  started?: HarnessId;
  pid: number;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  type?: string;
  method?: string;
  command?: number;
  params?: Json;
}

const logPath = join(tempHome(), "log");
Object.assign(process.env, {
  RPP_FAKE_LOG: logPath,
  RPP_CLAUDE_PATH: resolve(import.meta.dirname, "../fakes/claude.ts"),
  RPP_CODEX_PATH: resolve(import.meta.dirname, "../fakes/codex.ts"),
  RPP_KIRO_PATH: "/not-installed",
  RPP_ANTIGRAVITY_PATH: "/not-installed",
  CLAUDECODE: "1",
});
const app = createApp({ store: new Store(tempHome()) });
const { room, store } = app;
let id = "";
let top = "";

before(() => app.listen(0));
after(() => app.close());
beforeEach(() => {
  ({ id } = store.create("T", "iclr"));
  top = room.threads.list(id)[0]!.id;
  writeFileSync(join(store.dir(id), "paper", "main.tex"), "\\documentclass{article}");
  writeFileSync(logPath, "");
});

const logged = () =>
  readFileSync(logPath, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line) as Entry);
const requests = (method: string) => logged().flatMap((e) => (e.method === method ? [e.params!] : []));
const started = () => logged().filter((e) => e.started);
const choose = (harness: HarnessId, access?: Access, thread = top, role = "advisor-1") =>
  room.threads.update(id, thread, { models: { [role]: { harness, model: "", effort: "", access } } });
const ask = (text: string, role = "advisor-1", thread = top) => room.send(id, thread, role, text);
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 2000 && !ok(); i++) await new Promise((done) => setTimeout(done, 5));
  assert.ok(ok());
};
const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("each permission reaches Claude Code as the tools and the mode it stands for", async () => {
  const files = "Read,Glob,Grep";
  const levels = [
    ["read", files, "default"],
    ["ask", `${files},Write,Edit,Bash`, "default"],
    ["edits", `${files},Write,Edit,Bash`, "acceptEdits"],
    ["auto", `${files},Write,Edit,Bash`, "auto"],
    ["full", `${files},Write,Edit,Bash`, "bypassPermissions"],
  ] as const;
  await Promise.all(
    levels.map(async ([access]) => {
      const thread = room.threads.create(id, access).id;
      choose("claude", access, thread);
      assert.equal(await ask(`talk ${access}`, "advisor-1", thread), "Hello");
    }),
  );
  for (const [access, tools, mode] of levels) {
    const { pid } = logged().find((e) => e.type === "user" && JSON.stringify(e).includes(`talk ${access}"`))!;
    const { args = [] } = started().find((e) => e.pid === pid)!;
    assert.ok(args.includes(`--tools=${tools}`), `${access}: ${args}`);
    assert.ok(args.includes(`--permission-mode=${mode}`), `${access}: ${args}`);
    assert.equal(args.includes("--allow-dangerously-skip-permissions"), access === "full");
    assert.ok(args.includes("--strict-mcp-config"));
  }
});

test("each permission reaches Codex as the sandbox it stands for", async () => {
  for (const [access, sandbox, type, reviewer] of [
    ["read", "read-only", "readOnly", "user"],
    ["ask", "read-only", "readOnly", "user"],
    ["edits", "workspace-write", "workspaceWrite", "user"],
    ["auto", "workspace-write", "workspaceWrite", "auto_review"],
    ["full", "danger-full-access", "dangerFullAccess", "user"],
  ] as const) {
    const thread = room.threads.create(id, access).id;
    choose("codex", access, thread);
    assert.match(await ask("talk", "advisor-1", thread), /^Hello/);
    assert.equal(requests("thread/start").at(-1)!.sandbox, sandbox);
    const turn = requests("turn/start").at(-1)!;
    assert.deepEqual([turn.sandboxPolicy, turn.approvalsReviewer], [{ type }, reviewer]);
    if (access === "ask") assert.equal(turn.approvalPolicy, "untrusted");
  }
});

test("a reviewer can only read a copy of the paper, whatever was chosen for it", async () => {
  choose("claude", "full", top, "reviewer-1");
  choose("codex", "full", top, "reviewer-2");
  await Promise.all([ask("talk", "reviewer-1"), ask("talk", "reviewer-2")]);
  const claude = started().find((e) => e.started === "claude")!;
  assert.ok(claude.args!.includes("--tools=Read,Glob,Grep") && claude.args!.includes("--permission-mode=default"));
  const [codex] = requests("thread/start");
  assert.equal(codex!.permissions, "rpp-reviewer");
  assert.equal(requests("turn/start")[0]!.permissions, "rpp-reviewer");
  assert.equal((codex!.config as Json)["mcp_servers.paper"], undefined);
  for (const folder of [claude.cwd!, String(codex!.cwd)]) {
    assert.ok(realpathSync(folder).startsWith(join(realpathSync(store.home), "reviews")));
    assert.deepEqual(readdirSync(folder).sort(), ["paper", "venue.md"]);
  }
});

test("instructions in the author's files and settings do not reach the agents", async () => {
  choose("claude");
  await ask("talk");
  const { args, env } = started()[0]!;
  assert.equal(env!.CLAUDE_CODE_DISABLE_CLAUDE_MDS, "1");
  assert.equal(env!.CLAUDECODE, undefined);
  assert.match(args![args!.indexOf("--settings") + 1]!, /"disableAllHooks":true.*Edit\(\.\/STORY\.md\)/);
  choose("codex");
  await ask("talk");
  const config = requests("thread/start")[0]!.config as Json;
  assert.equal(config.project_doc_max_bytes, 0);
  assert.equal(config["mcp_servers.mail.enabled"], false);
});

test("a request from Claude Code to change a file shows what goes and what comes", async () => {
  choose("claude", "ask");
  const requestFor = async (prompt: string) => {
    const reply = ask(prompt);
    await until(() => room.approvals.of(id).length === 1);
    const [open] = room.approvals.of(id);
    room.approvals.answer(id, open!.id, false, false);
    await reply;
    return { title: open!.title, detail: open!.detail };
  };
  assert.deepEqual(await requestFor("edit a file"), {
    title: "Edit this file",
    detail: "/paper/main.tex\n\n-40 feedings.\r\n-\\badmacro\n+41 feedings.",
  });
  assert.deepEqual(await requestFor("write a file"), {
    title: "Write this file",
    detail: "/paper/new.tex\n\nHello",
  });
  const long = await requestFor("replace long text everywhere");
  assert.equal(long.title, "Edit this file outside the project");
  assert.match(
    long.detail,
    /^\/elsewhere\/main\.tex\n\nEverywhere in the file:\n-o+\n\[\d+ more characters are not shown\]\n\+n+\n\[/,
  );
});

for (const harness of ["claude", "codex"] as const) {
  test(`${harness}: a command waits for the author, and gets the answer`, async () => {
    choose(harness, "ask");
    for (const isAllowed of [true, false]) {
      const reply = ask("run a command");
      await until(() => room.approvals.of(id).length === 1);
      const [open] = room.approvals.of(id);
      assert.equal(open!.title, "Run a command");
      assert.match(open!.detail, /^make plots/);
      room.approvals.answer(id, open!.id, isAllowed, false);
      assert.match(await reply, isAllowed ? /^(allow|accept)$/ : /^(deny|decline)$/);
    }
  });

  test(`${harness}: a page is shown in the chat that asked for it`, async () => {
    const other = room.threads.create(id, "Other").id;
    for (const thread of [top, other]) choose(harness, "read", thread);
    await Promise.all([ask("show a page", "advisor-1", top), ask("show a page", "advisor-1", other)]);
    const shownIn = (thread: string) =>
      room.threads.state(id, thread).chats.flatMap((c) => c.messages.flatMap((m) => m.show?.title ?? []));
    assert.deepEqual([shownIn(top), shownIn(other)], [["Page"], ["Page"]]);
  });

  test(`${harness}: the app's tools still work in the next message, and after a restart`, async () => {
    const other = room.threads.create(id, "Other").id;
    choose(harness, "read", other);
    const shown = (from = app) =>
      from.room.threads.state(id, other).chats.flatMap((c) => c.messages.filter((m) => m.show)).length;
    for (const count of [1, 2, 3]) {
      await ask("show a page", "advisor-1", other);
      assert.equal(shown(), count);
    }
    await until(() => !room.chats.busy());
    const again = createApp({ store: new Store(store.home) });
    await again.listen(0);
    try {
      await again.room.send(id, other, "advisor-1", "show a page");
      assert.equal(shown(again), 4);
      const sessions = again.store.readChat(id, other, "advisor-1").turns.map((t) => t.session);
      assert.equal(new Set(sessions).size, 1);
    } finally {
      again.close();
    }
  });

  test(`${harness}: the next message goes on in the same session, and one after going back in a copy of it`, async () => {
    choose(harness);
    const turns = () => store.readChat(id, top, "advisor-1").turns;
    for (let i = 0; i < 2; i++) await ask("talk");
    const [first, second] = turns();
    assert.ok(first!.session && first!.session === second!.session);
    await until(() => !room.chats.busy());
    goBack(room, id, top, "advisor-1", second!.id, false);
    await ask("talk");
    assert.notEqual(turns()[1]!.session, first!.session);
    if (harness === "codex") {
      const [fork] = requests("thread/fork");
      assert.deepEqual([fork!.threadId, fork!.lastTurnId], [first!.session, first!.cursor]);
    } else {
      const args = started().at(-1)!.args!.join(" ");
      assert.match(args, new RegExp(`--resume=${first!.session}`));
      assert.match(args, new RegExp(`--resume-session-at=${first!.cursor}`));
      assert.match(args, /--fork-session/);
    }
  });

  test(`${harness}: stop reaches the agent`, async () => {
    choose(harness);
    const reply = assert.rejects(ask("wait"), /Stopped/);
    const isReading = () => JSON.stringify(logged()).includes(harness === "codex" ? "turn/start" : '"type":"user"');
    await until(isReading);
    room.stop(id, top, "advisor-1");
    await reply;
    assert.match(readFileSync(logPath, "utf8"), /interrupt/);
  });

  test(`${harness}: when the program ends without an answer the chat says so, and the next message works`, async () => {
    choose(harness);
    await assert.rejects(ask("crash"));
    assert.equal(
      room.threads
        .state(id, top)
        .chats.find((c) => c.roleId === "advisor-1")!
        .messages.at(-1)!.status,
      "error",
    );
    assert.match(await ask("talk"), /^Hello/);
  });
}

test("Claude Code says how to sign in", async () => {
  choose("claude");
  await assert.rejects(ask("fail"), /not signed in. Run `claude`[\s\S]*401 Unauthorized/);
});

test("a command that an agent started stops when the agent ends", async () => {
  choose("claude");
  await assert.rejects(ask("crash during a command"));
  const command = logged().find((e) => e.command)!.command!;
  await until(() => !isAlive(command));
});

test("no agent is left running when the app closes", async () => {
  room.threads.update(id, top, { models: { writer: { harness: "claude", model: "", effort: "" } } });
  const reply = assert.rejects(ask("wait", "writer"));
  await until(() => logged().some((e) => e.type === "user"));
  choose("codex");
  await ask("talk");
  const pids = started().map((e) => e.pid);
  assert.ok(pids.length && pids.every(isAlive));
  app.close();
  await reply;
  await until(() => !pids.some(isAlive));
});
