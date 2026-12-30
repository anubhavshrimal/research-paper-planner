import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";

const MAX_JSON = 20_000_000;

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function send(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

export async function readBody(req: IncomingMessage): Promise<unknown> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "Send JSON.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_JSON) throw new HttpError(413, "That is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "That is not valid JSON.");
  }
}

export const parse = <S extends z.ZodRawShape>(req: IncomingMessage, shape: S) => parseAs(req, z.object(shape));

export async function parseAs<T>(req: IncomingMessage, schema: z.ZodType<T>) {
  const result = schema.safeParse(await readBody(req));
  if (!result.success) throw new HttpError(400, "That request is not valid.");
  return result.data;
}
