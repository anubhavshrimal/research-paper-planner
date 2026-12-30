import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { Codex } from "../../server/harness/codex.ts";
import type { ApprovalRequest, Turn } from "../../server/harness/types.ts";
import { tempHome } from "../helpers.ts";

process.env.RPP_CODEX_PATH = resolve(import.meta.dirname, "../fakes/codex.ts");
const log = join(tempHome(), "frames");
process.env.RPP_FAKE_LOG = log;

interface Sent {
  method?: string;
  params: Record<string, unknown>;
}
const sent = (method: string) =>
  (existsSync(log) ? readFileSync(log, "utf8") : "")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Sent)
    .filter((frame) => frame.method === method)
    .map((frame) => frame.params);
const received = async (method: string) => {
  while (!sent(method).length) await new Promise((r) => setTimeout(r, 5));
};

const tools = [{ name: "show" }] as Turn["tools"];

function setup(t: TestContext, mode = "", stopLimit?: number, toolsLimit?: number) {
  process.env.RPP_FAKE_MODE = mode;
  if (existsSync(log)) rmSync(log);
  const closed: string[] = [];
  const codex = new Codex(
    () => ({ url: "http://tools", token: "secret", close: () => closed.push("closed") }),
    stopLimit,
    toolsLimit,
  );
  t.after(() => codex.stop());

  async function run(prompt: string, options: Partial<Turn> = {}, isApproved = true) {
    const seen = { text: "", session: "", cursor: "", activity: [] as string[], asked: [] as ApprovalRequest[] };
    await codex.run({
      cwd: tempHome(),
      prompt,
      system: "Be brief.",
      model: "",
      effort: "",
      access: "edits",
      confined: false,
      web: false,
      tools: [],
      context: { role: { kind: "advisor" } } as Turn["context"],
      signal: new AbortController().signal,
      onSession: (id) => (seen.session = id),
      onCursor: (cursor) => (seen.cursor = cursor),
      onText: (delta) => (seen.text += delta),
      onActivity: (text) => seen.activity.push(text),
      approve: async (request) => {
        seen.asked.push(request);
        return isApproved;
      },
      ...options,
    });
    return seen;
  }
  return { codex, run, closed };
}

test("a Codex turn sends the instructions and permission, and returns the text", async (t) => {
  const { run, closed } = setup(t);
  const seen = await run("talk", { access: "read", model: "big", effort: "high", web: true, tools });
  assert.equal(seen.text, "Hello\n\nDone.");
  assert.deepEqual(seen.activity, ["Searching the web"]);
  assert.match(seen.session, /^thread-/);
  assert.equal(seen.cursor, "turn-1");
  assert.deepEqual(closed, ["closed"]);

  const [thread] = sent("thread/start");
  assert.equal(thread?.sandbox, "read-only");
  assert.equal(thread?.developerInstructions, "Be brief.");
  const config = thread?.config as Record<string, unknown>;
  assert.equal(config.web_search, "live");
  assert.equal(config["mcp_servers.mail.enabled"], false);
  assert.deepEqual(config["mcp_servers.paper"], {
    url: "http://tools",
    http_headers: { Authorization: "Bearer secret" },
    startup_timeout_sec: 30,
    tool_timeout_sec: 2700,
    enabled: true,
  });
  const [turn] = sent("turn/start");
  assert.deepEqual([turn?.model, turn?.effort, turn?.sandboxPolicy], ["big", "high", { type: "readOnly" }]);
});

test("Codex continues a thread it has open, and loads it again after a restart", async (t) => {
  const { codex, run } = setup(t);
  const { session } = await run("talk");
  const resume = { session, branch: false, cursor: undefined };
  assert.equal((await run("talk", { resume })).session, session);
  assert.equal(sent("thread/resume").length, 0);
  codex.reset();
  assert.equal((await run("talk", { resume })).session, session);
  assert.deepEqual(
    sent("thread/resume").map((p) => p.threadId),
    [session],
  );
  assert.equal(sent("initialize").length, 2);
});

test("Codex branches a thread from the given turn", async (t) => {
  const { run } = setup(t);
  const { session, cursor } = await run("talk");
  const fork = await run("talk", { resume: { session, branch: true, cursor } });
  assert.notEqual(fork.session, session);
  const [params] = sent("thread/fork");
  assert.deepEqual([params?.threadId, params?.lastTurnId], [session, cursor]);
});

test("a thread Codex no longer has is reported as lost", async (t) => {
  const { run } = setup(t);
  await assert.rejects(run("talk", { resume: { session: "gone", branch: false, cursor: undefined } }), {
    lostSession: true,
  });
});

test("Codex asks the author, and passes on the answer", async (t) => {
  const { run } = setup(t);
  const allowed = await run("run a command");
  assert.equal(allowed.text, "accept");
  assert.deepEqual(allowed.asked, [
    { title: "Run a command outside the sandbox", detail: "make plots\n\nIt needs the network.", always: undefined },
  ]);
  const refused = await run("change a file", { access: "ask" }, false);
  assert.equal(refused.text, "decline");
  assert.deepEqual(refused.asked, [{ title: "Change files", detail: "notes/a.md\n+hello", always: undefined }]);
});

test("a long change says how much is not shown, and names every file", async (t) => {
  const { run } = setup(t);
  const [request] = (await run("change long files", { access: "ask" })).asked;
  assert.match(
    request?.detail ?? "",
    /^notes\/long\.md\n\++\n\[1000 more characters are not shown\]\n\nnotes\/a\.md\n\+hello$/,
  );
});

test("the author sees which files Codex wants to add, delete or move, and where to", async (t) => {
  const { run } = setup(t);
  const [request] = (await run("arrange files", { access: "ask" })).asked;
  assert.equal(
    request?.detail,
    [
      "Add paper/new.tex\nHello",
      "Delete paper/old.tex\nBye",
      "Move paper/draft.tex to paper/results.tex\n-a\n+b",
      "Move paper/a.tex to paper/b.tex",
    ].join("\n\n"),
  );
});

test("an advisor's opinion from Codex has no progress notes, and other roles keep them", async (t) => {
  const { run } = setup(t);
  assert.equal((await run("think aloud")).text, "The claim is too strong.");
  const context = { role: { kind: "writer" } } as Turn["context"];
  assert.equal(
    (await run("think aloud", { context })).text,
    "I will read the story.\n\nNow I compare.\n\nThe claim is too strong.",
  );
});

test("what an advisor wrote as a note is kept when there is no other answer", async (t) => {
  const { run } = setup(t);
  assert.equal((await run("answer in a note")).text, "The claim is too strong.");
  assert.equal((await run("change the label")).text, "The claim is too strong.");
  let text = "";
  const onText = (delta: string) => (text += delta);
  await assert.rejects(run("note and fail", { onText }), /overloaded/);
  assert.equal(text, "The claim is");
  text = "";
  const stop = new AbortController();
  const reply = run("note and wait", { onText, signal: stop.signal });
  while (sent("turn/start").length < 4) await new Promise((r) => setTimeout(r, 5));
  setTimeout(() => stop.abort(), 50);
  await reply;
  assert.equal(text, "The claim is");
});

test("with Read only, Codex is refused without asking the author", async (t) => {
  const { run } = setup(t);
  for (const prompt of ["run a command", "change a file"]) {
    const seen = await run(prompt, { access: "read" });
    assert.equal(seen.text, "decline");
    assert.deepEqual(seen.asked, []);
  }
});

test("Codex may use the app's tools, and no others", async (t) => {
  const { run } = setup(t);
  assert.equal((await run("use other tools")).text, "accept decline");
});

test("stopping interrupts the turn, and Codex stays usable", async (t) => {
  const { run } = setup(t);
  const abort = new AbortController();
  const seen = await run("wait", { signal: abort.signal, onText: () => abort.abort() });
  assert.deepEqual(sent("turn/interrupt"), [{ threadId: seen.session, turnId: seen.cursor }]);
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
  assert.equal(sent("initialize").length, 1);
});

test("a failed turn says how to sign in", async (t) => {
  const { run, closed } = setup(t);
  await assert.rejects(run("fail"), /not signed in. Run `codex login`[\s\S]*401 Unauthorized/);
  assert.deepEqual(closed, ["closed"]);
});

test("when Codex crashes, every turn ends with its last words, and the next one starts it again", async (t) => {
  const { run } = setup(t);
  const waiting = assert.rejects(run("wait"), /closed unexpectedly/);
  await assert.rejects(run("crash"), /closed unexpectedly. out of memory/);
  await waiting;
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
});

test("Codex reports its version and the models it offers", async (t) => {
  const { codex } = setup(t);
  assert.deepEqual(await codex.check(new AbortController().signal), {
    version: "codex-cli 1.2.3",
    models: [{ id: "big", name: "Big" }],
  });
});

test("a Codex that does not answer its check is stopped, and the next check starts a new one", async (t) => {
  const { codex } = setup(t, "silent");
  const limit = new AbortController();
  const check = assert.rejects(codex.check(limit.signal), /stopped/);
  await received("initialize");
  limit.abort();
  await check;
  process.env.RPP_FAKE_MODE = "";
  assert.equal((await codex.check(new AbortController().signal)).models.length, 1);
});

test("a check that runs out of time leaves a running turn alone", async (t) => {
  const { codex, run } = setup(t, "no models");
  const [turn, check] = [new AbortController(), new AbortController()];
  const onText = async () => {
    codex.check(check.signal).catch(() => {});
    await received("model/list");
    check.abort();
    turn.abort();
  };
  const seen = await run("wait", { signal: turn.signal, onText: () => void onText() });
  assert.deepEqual(sent("turn/interrupt"), [{ threadId: seen.session, turnId: seen.cursor }]);
  assert.equal(sent("initialize").length, 1);
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
});

test("a stop while the thread opens means no turn is started", async (t) => {
  const { run, closed } = setup(t, "slow thread");
  const abort = new AbortController();
  const stopped = run("talk", { signal: abort.signal });
  await received("thread/start");
  abort.abort();
  const seen = await stopped;
  assert.deepEqual([seen.text, seen.session], ["", ""]);
  assert.equal(sent("turn/start").length, 0);
  assert.deepEqual(closed, ["closed"]);
});

test("a restart that waited for a thread to open happens even when it does not open", async (t) => {
  const { codex, run } = setup(t, "broken thread");
  const failed = assert.rejects(run("talk"), /no thread today/);
  await received("thread/start");
  codex.reset();
  await failed;
  process.env.RPP_FAKE_MODE = "";
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
  assert.equal(sent("initialize").length, 2);
});

test("what belongs to an earlier turn does not reach this one", async (t) => {
  const { run } = setup(t);
  const seen = await run("hear an earlier turn");
  assert.equal(seen.text, "The old one was told: decline");
  assert.deepEqual(seen.asked, []);
});

test("a stop that Codex does not confirm holds the conversation until Codex is ended", async (t) => {
  const { run } = setup(t, "deaf", 300);
  const [first, other] = [new AbortController(), new AbortController()];
  let isOtherRunning = () => {};
  const otherRuns = new Promise<void>((resolve) => (isOtherRunning = resolve));
  let isOver = false;
  const stuck = run("wait", { signal: first.signal, onText: () => void otherRuns.then(() => first.abort()) }).then(
    () => {
      isOver = true;
    },
  );
  const busy = run("wait", { signal: other.signal, onText: () => isOtherRunning() });
  await received("turn/interrupt");
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(isOver, false, "it let go while the turn may still run");
  other.abort();
  await Promise.all([stuck, busy]);
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
  assert.equal(sent("initialize").length, 2);
});

test("a stop before the turn has started is sent once it has", async (t) => {
  const { run } = setup(t, "slow start");
  const abort = new AbortController();
  const seen = await run("wait", { signal: abort.signal, onCursor: () => abort.abort() });
  assert.equal(sent("turn/interrupt")[0]?.threadId, seen.session);
  assert.equal((await run("talk")).text, "Hello\n\nDone.");
  assert.equal(sent("initialize").length, 1);
});

test("Codex keeps a reviewer inside its folder, in every turn", async (t) => {
  const { codex, run } = setup(t);
  const reviewer = { access: "read", confined: true } as const;
  const { session, cursor } = await run("talk", reviewer);
  codex.reset();
  await run("talk", { ...reviewer, resume: { session, branch: false, cursor } });
  await run("talk", { ...reviewer, resume: { session, branch: true, cursor } });
  for (const method of ["thread/start", "thread/resume", "thread/fork"]) {
    const params = sent(method)[0]!;
    const { filesystem } = (params.config as Record<string, { filesystem: Record<string, unknown> }>)[
      `permissions.${params.permissions}`
    ]!;
    assert.equal(filesystem[":root"], "deny", method);
    assert.deepEqual(filesystem[":workspace_roots"], { ".": "read" }, method);
    assert.equal(params.sandbox, undefined, method);
  }
  assert.equal(sent("turn/start").length, 3);
  for (const params of sent("turn/start")) {
    assert.equal(params.permissions, "rpp-reviewer");
    assert.equal(params.sandboxPolicy, undefined);
  }
});

test("a Codex that cannot do that gets no prompt from a reviewer", async (t) => {
  const { codex, run } = setup(t, "no profiles");
  const reviewer = { access: "read", confined: true } as const;
  await assert.rejects(run("talk", reviewer), /cannot keep a reviewer inside its folder/);
  codex.reset();
  if (process.platform === "linux") {
    process.env.RPP_FAKE_MODE = "no sandbox";
    await assert.rejects(run("talk", reviewer), /cannot keep a reviewer inside its folder/);
  }
  assert.equal(sent("turn/start").length, 0);
});

test("a Codex that keeps a conversation in memory goes on in a copy, which gets the new tool settings", async (t) => {
  for (const mode of ["keeps threads", "no unsubscribe"]) {
    const { run } = setup(t, mode);
    const { session } = await run("talk", { tools });
    const next = await run("talk", { tools, resume: { session, branch: false, cursor: undefined } });
    assert.notEqual(next.session, session);
    assert.equal(sent("thread/fork")[0]?.threadId, session);
  }
});

test("a conversation that Codex unloads at once goes on in the same session", async (t) => {
  const { run } = setup(t, "unloads at once");
  const { session } = await run("talk", { tools });
  assert.equal((await run("talk", { tools, resume: { session, branch: false, cursor: undefined } })).session, session);
  assert.equal(sent("thread/fork").length, 0);
});

test("Codex gets no prompt while it cannot use the app's tools", async (t) => {
  const problems = {
    "broken tools": /Transport error: HTTP 500$/,
    "silent tools": /did not answer/,
    "unsure tools": /$/,
  };
  for (const [mode, why] of Object.entries(problems)) {
    const { run } = setup(t, mode, undefined, 100);
    await assert.rejects(run("talk", { tools }), ({ message }: Error) => {
      assert.match(message, /^Codex could not connect to the app's tools\. Try again\./);
      assert.match(message, why);
      return true;
    });
    assert.equal(sent("turn/start").length, 0);
    assert.equal((await run("talk")).text, "Hello\n\nDone.");
  }
});

test("a stop ends the wait for the app's tools", async (t) => {
  const { run } = setup(t, "silent tools");
  const stop = new AbortController();
  const reply = run("talk", { tools, signal: stop.signal });
  await received("mcpServerStatus/list");
  const from = Date.now();
  stop.abort();
  await reply;
  assert.ok(Date.now() - from < 5000);
  assert.equal(sent("turn/start").length, 0);
});
