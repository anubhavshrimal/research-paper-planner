import type { ChildProcess } from "node:child_process";
import { HarnessError } from "./types.ts";

export type Json = Record<string, unknown>;
interface Frame {
  id?: number | string;
  method?: string;
  params?: Json;
  result?: unknown;
  error?: { message?: string };
}
interface Options {
  name: string;
  /** Fields to add to every frame. */
  envelope?: Json;
  onNotice(method: string, params: Json): void;
  onRequest(method: string, params: Json): Promise<unknown>;
}

export class NoAnswerError extends HarnessError {}

export class JsonRpc {
  private readonly child: ChildProcess;
  private readonly options: Options;
  private nextId = 0;
  private closed?: Error;
  private waiting = new Map<
    number | string,
    { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout | undefined }
  >();

  constructor(child: ChildProcess, options: Options) {
    this.child = child;
    this.options = options;
    // readline would also split at U+2028, which JSON allows inside a string.
    let rest = "";
    child.stdout?.setEncoding("utf8").on("data", (text: string) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) this.receive(line);
    });
  }

  private send(frame: Json) {
    this.child.stdin?.write(`${JSON.stringify({ ...this.options.envelope, ...frame })}\n`);
  }

  notify(method: string, params?: Json) {
    this.send({ method, params });
  }

  /** Without a time limit, it waits until the program answers or ends. */
  request(method: string, params: Json, timeout?: number): Promise<unknown> {
    if (this.closed) return Promise.reject(this.closed);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const giveUp = () => {
        this.waiting.delete(id);
        reject(new NoAnswerError(`${this.options.name} did not answer (${method}).`));
      };
      this.waiting.set(id, { resolve, reject, timer: timeout ? setTimeout(giveUp, timeout) : undefined });
      this.send({ id, method, params });
    });
  }

  close(error: Error) {
    this.closed ??= error;
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.waiting.clear();
  }

  private receive(line: string) {
    let frame: Frame;
    try {
      frame = JSON.parse(line) as Frame;
    } catch {
      return;
    }
    if (typeof frame !== "object" || !frame) return;
    const { id, method, params = {}, result, error } = frame;
    if (method && id !== undefined) {
      void this.options.onRequest(method, params).then(
        (answer) => this.send({ id, result: answer }),
        (e: Error) => this.send({ id, error: { code: -32603, message: e.message } }),
      );
    } else if (method) this.options.onNotice(method, params);
    else if (id !== undefined) {
      const waiter = this.waiting.get(id);
      if (!waiter) return;
      this.waiting.delete(id);
      clearTimeout(waiter.timer);
      if (error) waiter.reject(new HarnessError(error.message ?? `${this.options.name} reported an error.`));
      else waiter.resolve(result);
    }
  }
}
