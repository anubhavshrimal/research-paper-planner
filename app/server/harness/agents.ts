import type { HarnessId, HarnessInfo, HarnessStatus } from "../../model.ts";
import { UserError } from "../errors.ts";
import type { Harness } from "./types.ts";
import { HarnessError } from "./types.ts";

const CHECK_LIMIT = 20_000;

async function check(harness: Harness, limit: number): Promise<HarnessStatus> {
  const signal = AbortSignal.timeout(limit);
  const tooLate = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () =>
      reject(new HarnessError(`${harness.name} did not answer within ${limit / 1000} seconds.`)),
    );
  });
  try {
    return await Promise.race([harness.check(signal), tooLate]);
  } catch (error) {
    return { version: "", models: [], problem: (error as Error).message };
  }
}

/** What is installed is known at once. The rest takes each agent a while, so it is asked for one agent at a time. */
export class Agents {
  private readonly harnesses: Harness[];
  private readonly limit: number;
  private known = new Map<HarnessId, { path: string; status: Promise<HarnessStatus> }>();

  constructor(harnesses: Harness[], limit = CHECK_LIMIT) {
    this.harnesses = harnesses;
    this.limit = limit;
  }

  list(): HarnessInfo[] {
    return this.harnesses.map((h) => ({
      id: h.id,
      name: h.name,
      hint: h.hint,
      access: h.access,
      path: h.find() ?? "",
    }));
  }

  status(id: string): Promise<HarnessStatus> {
    const harness = this.harness(id);
    const path = harness.find();
    if (!path) return Promise.resolve({ version: "", models: [] });
    const known = this.known.get(harness.id);
    if (known?.path === path) return known.status;
    const status = check(harness, this.limit);
    this.known.set(harness.id, { path, status });
    return status;
  }

  checkAgain(id: string) {
    const harness = this.harness(id);
    this.known.delete(harness.id);
    harness.reset();
    return this.status(id);
  }

  private harness(id: string) {
    const harness = this.harnesses.find((h) => h.id === id);
    if (!harness) throw new UserError(`This version of the app does not know the agent "${id}".`);
    return harness;
  }
}
