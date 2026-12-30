import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { Turn } from "../harness/types.ts";
import { runTool } from "../team/tools.ts";
import { HttpError, readBody, send } from "./respond.ts";

interface Call {
  id?: number | string;
  method?: string;
  params?: {
    protocolVersion?: string;
    name?: string;
    arguments?: Record<string, unknown>;
    _meta?: { progressToken?: string | number };
  };
}

const PROGRESS_EVERY = 60_000;

export class ToolServer {
  private turns = new Map<string, Turn>();
  private readonly progressEvery: number;

  constructor(progressEvery = PROGRESS_EVERY) {
    this.progressEvery = progressEvery;
  }

  open(turn: Turn, port: number) {
    const token = randomBytes(24).toString("base64url");
    this.turns.set(token, turn);
    const close = () => void this.turns.delete(token);
    return { url: `http://127.0.0.1:${port}/mcp`, token, close };
  }

  async handle(req: IncomingMessage, res: ServerResponse) {
    const turn = this.turns.get(/^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "");
    if (!turn) throw new HttpError(401, "Unknown token.");
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const { id, method, params } = (await readBody(req)) as Call;
    if (id === undefined) return void res.writeHead(202).end();
    const reply = (result: unknown) => {
      if (res.headersSent) res.end(event({ id, result }));
      else send(res, { jsonrpc: "2.0", id, result });
    };
    const refuse = (code: number, message: string) => send(res, { jsonrpc: "2.0", id, error: { code, message } });
    switch (method) {
      case "initialize":
        return reply({
          protocolVersion: params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "paper", version: "1.0.0" },
        });
      case "ping":
        return reply({});
      case "tools/list":
        return reply({
          tools: turn.tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: z.toJSONSchema(z.object(t.schema), { io: "input" }),
            annotations: { readOnlyHint: t.readOnly },
          })),
        });
      case "tools/call": {
        const tool = turn.tools.find((t) => t.name === params?.name);
        if (!tool) return refuse(-32602, "Unknown tool.");
        const stopProgress = this.reportProgress(req, res, params?._meta?.progressToken);
        const result = await runTool(tool, params?.arguments ?? {}, turn.context).finally(stopProgress);
        return reply(result);
      }
      default:
        return refuse(-32601, "Not supported.");
    }
  }
  /** Kiro gives up on a call after five silent minutes, and a teammate can take longer to answer. */
  private reportProgress(req: IncomingMessage, res: ServerResponse, progressToken?: string | number) {
    if (progressToken === undefined || !req.headers.accept?.includes("text/event-stream")) return () => {};
    let progress = 0;
    const timer = setInterval(() => {
      if (!res.headersSent) res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      res.write(event({ method: "notifications/progress", params: { progressToken, progress: ++progress } }));
    }, this.progressEvery);
    return () => clearInterval(timer);
  }
}

const event = (frame: object) => `data: ${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n\n`;
