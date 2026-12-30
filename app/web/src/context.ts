import { createContext, useContext } from "react";
import type { ProjectState, Start, ThreadInfo, ThreadState } from "../../model.ts";
import type { Agent, AgentChecks } from "./agents.tsx";
import type { AllDrafts, DraftChange } from "./drafts.ts";

export interface AppStart extends Start {
  harnesses: Agent[];
}
export type Page = "room" | "questions" | "files" | "tasks" | "guides" | "team";

export interface SideTabs {
  tabs: string[];
  active: string;
  line?: number;
}
export const START_TABS: SideTabs = { tabs: ["questions"], active: "questions" };
export const withTab = ({ tabs }: SideTabs, tab: string): SideTabs => ({
  tabs: tabs.includes(tab) ? tabs : [...tabs, tab],
  active: tab,
});

const LONGEST_WAIT = 30_000;
let stopWaiting = () => {};

/** Puts the cursor in a message box as soon as it is on the page, unless the author does something else first. */
export function focusBox(key: string) {
  stopWaiting();
  const wait = new AbortController();
  const tryFocus = () => {
    const box = document.getElementById(`box-${key}`);
    box?.focus();
    if (!box || document.activeElement !== box) return;
    box.closest(".pane")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    wait.abort();
  };
  const observer = new MutationObserver(tryFocus);
  const timer = setTimeout(() => wait.abort(), LONGEST_WAIT);
  wait.signal.addEventListener("abort", () => {
    observer.disconnect();
    clearTimeout(timer);
  });
  stopWaiting = () => wait.abort();
  // A menu that closes gives the cursor back to its button first.
  setTimeout(() => {
    if (wait.signal.aborted) return;
    for (const event of ["pointerdown", "keydown"])
      addEventListener(event, stopWaiting, { capture: true, signal: wait.signal });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    tryFocus();
  });
}

export interface AppContext {
  start: AppStart;
  state: ProjectState;
  open: Record<string, ThreadState>;
  threadId: string;
  main: ThreadInfo;
  watch(threadId: string): void;
  go(page: Page, threadId?: string): void;
  fail(error: unknown): void;
  act<T = unknown>(method: string, path: string, body?: unknown, submission?: string): Promise<T | undefined>;
  refresh(): Promise<unknown>;
  refreshStart(): Promise<unknown>;
  checks: AgentChecks;
  drafts: AllDrafts;
  setDraft(key: string, change: DraftChange): void;
  side: SideTabs;
  setSide(threadId: string, change: Partial<SideTabs>): void;
  openSideChat(threadId: string, parentId: string): void;
  panel: boolean;
  setPanel(open: boolean): void;
  follow(chat: { threadId: string; parentId?: string; roleId?: string } | undefined): void;
  openFile(path: string, line?: number): void;
  roleOf: Record<string, string>;
  setRole(threadId: string, roleId: string): void;
}

const Context = createContext<AppContext | undefined>(undefined);
export const AppProvider = Context.Provider;
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error("useApp needs an AppProvider");
  return value;
}

export function useName() {
  const { team } = useApp().start.settings;
  return (roleId: string) => team.find((r) => r.id === roleId)?.name ?? "The team";
}
