import { useCallback, useEffect, useMemo, useState } from "react";
import type { HarnessId, HarnessInfo, HarnessStatus } from "../../model.ts";
import { call } from "./api.ts";

export interface Agent extends HarnessInfo {
  /** Missing until its check ends. */
  status?: HarnessStatus;
}
export interface AgentChecks {
  isChecking: boolean;
  checkAgain(): void;
}

export function useAgents(
  installed: HarnessInfo[] | undefined,
  refreshStart: () => Promise<unknown>,
  fail: (error: unknown) => void,
) {
  const [statuses, setStatuses] = useState<Partial<Record<HarnessId, HarnessStatus>>>({});
  const [waiting, setWaiting] = useState(0);
  const load = useCallback(
    async (method: "GET" | "POST", id: string) => {
      setWaiting((n) => n + 1);
      try {
        const status = await call<HarnessStatus>(method, `agents/${id}`);
        setStatuses((all) => ({ ...all, [id]: status }));
      } catch (e) {
        fail(e);
      } finally {
        setWaiting((n) => n - 1);
      }
    },
    [fail],
  );

  const found = JSON.stringify(installed?.filter((h) => h.path).map((h) => [h.id, h.path]) ?? []);
  useEffect(() => {
    for (const [id] of JSON.parse(found) as [HarnessId, string][]) void load("GET", id);
  }, [found, load]);

  const agents = useMemo(
    () => (installed ?? []).map((h): Agent => ({ ...h, status: statuses[h.id] })),
    [installed, statuses],
  );
  const isChecking = waiting > 0;
  const checks = useMemo<AgentChecks>(
    () => ({
      isChecking,
      checkAgain: () => {
        void refreshStart();
        for (const h of installed ?? []) void load("POST", h.id);
      },
    }),
    [isChecking, installed, load, refreshStart],
  );
  return { agents, checks };
}

export const troubleWith = (agent: Agent | undefined) =>
  agent && (agent.path ? agent.status?.problem : `${agent.hint} Then check again.`);

export function CheckAgain({ isChecking, checkAgain }: AgentChecks) {
  return (
    <button type="button" className="link" disabled={isChecking} onClick={checkAgain}>
      {isChecking ? "Checking…" : "Check again"}
    </button>
  );
}
