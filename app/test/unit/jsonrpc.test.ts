import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { JsonRpc, NoAnswerError } from "../../server/harness/jsonrpc.ts";

// Replies to "echo" with the frame it got, asks "question" back when told to, and is silent otherwise.
const PROGRAM = `
const send = (frame) => console.log(JSON.stringify(frame));
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const frame = JSON.parse(line);
  if (frame.method === "echo") send({ id: frame.id, result: frame });
  if (frame.method === "refuse") send({ id: frame.id, error: { message: "Not today." } });
  if (frame.method === "ask") { console.log("not JSON"); send({ id: "q", method: "question", params: { n: 1 } }); }
  if (frame.id === "q") send({ method: "heard", params: frame.result ?? frame.error });
});`;

function setup(t: TestContext, answer: () => Promise<unknown> = async () => ({})) {
  const child = spawn(process.execPath, ["-e", PROGRAM]);
  t.after(() => child.kill());
  const notices: [string, unknown][] = [];
  let heard = () => {};
  const next = new Promise<void>((resolve) => (heard = resolve));
  const rpc = new JsonRpc(child, {
    name: "Agent",
    envelope: { jsonrpc: "2.0" },
    onNotice: (method, params) => {
      notices.push([method, params]);
      heard();
    },
    onRequest: answer,
  });
  return { rpc, notices, next };
}

test("requests get their own reply or error, and every frame has the extra fields", async (t) => {
  const { rpc } = setup(t);
  const [one, two] = await Promise.all([rpc.request("echo", { n: 1 }), rpc.request("echo", { n: 2 })]);
  assert.deepEqual(one, { jsonrpc: "2.0", id: 1, method: "echo", params: { n: 1 } });
  assert.deepEqual(two, { jsonrpc: "2.0", id: 2, method: "echo", params: { n: 2 } });
  await assert.rejects(rpc.request("refuse", {}), /Not today/);
});

test("the program's own requests are answered, and a line that is not JSON is ignored", async (t) => {
  const yes = setup(t, async () => ({ ok: true }));
  yes.rpc.notify("ask");
  await yes.next;
  assert.deepEqual(yes.notices, [["heard", { ok: true }]]);
  const no = setup(t, () => Promise.reject(new Error("No such thing.")));
  no.rpc.notify("ask");
  await no.next;
  assert.deepEqual(no.notices, [["heard", { code: -32603, message: "No such thing." }]]);
});

test("a line separator inside a text does not split a frame, and neither does a slow pipe", async (t) => {
  const { rpc } = setup(t);
  const text = `One\u2028two \u00e9${"x".repeat(300_000)}`;
  assert.deepEqual(((await rpc.request("echo", { text })) as { params: unknown }).params, { text });
});

test("a request can have a time limit, and closing ends all that still wait", async (t) => {
  const { rpc } = setup(t);
  const patient = assert.rejects(rpc.request("wait", {}), /It ended/);
  await assert.rejects(rpc.request("wait", {}, 20), NoAnswerError);
  assert.ok(await rpc.request("echo", {}));
  rpc.close(new Error("It ended."));
  await patient;
  await assert.rejects(rpc.request("echo", {}), /It ended/);
});
