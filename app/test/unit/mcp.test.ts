import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { Turn } from "../../server/harness/types.ts";
import { ToolServer } from "../../server/http/mcp.ts";

test("a slow tool call reports progress to an agent that asks for it, so the agent keeps waiting", async (t) => {
  const tools = new ToolServer(5);
  const server = createServer((req, res) => void tools.handle(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  let onStart: (finish: (answer: string) => void) => void;
  const nextStart = () => new Promise<(answer: string) => void>((resolve) => (onStart = resolve));
  const slow = { name: "ask", schema: {}, run: () => new Promise<string>((resolve) => onStart(resolve)) };
  const turn = { tools: [slow], context: { projectId: "p", threadId: "t", role: { id: "r" } } } as unknown as Turn;
  const { url, token } = tools.open(turn, port);
  const call = (meta: object, accept = "application/json, text/event-stream") =>
    fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: accept },
      body: JSON.stringify({ id: 1, method: "tools/call", params: { name: "ask", _meta: meta } }),
    });

  const started = nextStart();
  const res = await call({ progressToken: 7 });
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  (await started)("HERON");
  const frames = (await res.text())
    .split("\n\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line.replace(/^data: /, "")) as { id?: number; method?: string; params?: object });
  assert.deepEqual(frames[0], {
    jsonrpc: "2.0",
    method: "notifications/progress",
    params: { progressToken: 7, progress: 1 },
  });
  const result = { content: [{ type: "text", text: "HERON" }] };
  assert.deepEqual(frames.at(-1), { jsonrpc: "2.0", id: 1, result });

  for (const [meta, accept] of [[{}], [{ progressToken: 7 }, "application/json"]] as const) {
    const started = nextStart();
    const waiting = call(meta, accept);
    const finish = await started;
    setTimeout(() => finish("HERON"), 30);
    const answer = await waiting;
    assert.equal(answer.headers.get("content-type"), "application/json");
    assert.deepEqual(await answer.json(), { jsonrpc: "2.0", id: 1, result });
  }
});

test("a tool credential works for one reply only", async (t) => {
  const tools = new ToolServer();
  const server = createServer((req, res) => {
    tools.handle(req, res).catch((error: { status: number }) => res.writeHead(error.status).end());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const turn = () => ({ tools: [], context: { projectId: "p", threadId: "t", role: { id: "r" } } }) as unknown as Turn;
  const statusOf = async ({ url, token }: { url: string; token: string }) => {
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    return (await fetch(url, { method: "POST", headers, body: '{"id":1,"method":"ping"}' })).status;
  };

  const first = tools.open(turn(), port);
  assert.equal(await statusOf(first), 200);
  first.close();
  assert.equal(await statusOf(first), 401);
  const second = tools.open(turn(), port);
  assert.equal(await statusOf(second), 200);
  assert.equal(await statusOf(first), 401);
  first.close();
  assert.equal(await statusOf(second), 200);
});
