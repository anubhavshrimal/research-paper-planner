import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Start } from "../../model.ts";
import type { AgentChecks } from "./agents.tsx";
import { useAgents } from "./agents.tsx";
import { saveAnswers } from "./answers.ts";
import { call } from "./api.ts";
import type { AppContext, AppStart, Page, SideTabs } from "./context.ts";
import { AppProvider, focusBox, START_TABS, withTab } from "./context.ts";
import { boxKey, draftsIn } from "./drafts.ts";
import { PolicyDialog } from "./PolicyDialog.tsx";
import { Files } from "./pages/Files.tsx";
import { Guides } from "./pages/Guides.tsx";
import { Questions } from "./pages/Questions.tsx";
import { Tasks } from "./pages/Tasks.tsx";
import { Team } from "./pages/Team.tsx";
import { Welcome } from "./pages/Welcome.tsx";
import { usePaper } from "./paper.ts";
import { Room } from "./room/Room.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { remember, remembered } from "./storage.ts";
import { PaperFiles } from "./ui/Markdown.tsx";

const PAGES = { room: Room, questions: Questions, files: Files, tasks: Tasks, guides: Guides, team: Team };
const WIDE_SCREEN = 1180;
// As in small-screens.css, where the side panel covers the conversation.
const COVERED = "(max-width: 900px)";
const ERROR_TIME = 9000;

interface Place {
  id: string;
  page: Page;
  threadId: string;
}
function readPlace(): Place {
  const [, id = "", page = "room", threadId = ""] = location.hash.split("/");
  return { id, page: page in PAGES ? (page as Page) : "room", threadId };
}

export function App() {
  const [loaded, setLoaded] = useState<Start>();
  const [place, setPlace] = useState(readPlace);
  const [error, setError] = useState("");
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);
  const refreshStart = useCallback(() => call<Start>("GET", "start").then(setLoaded, fail), [fail]);
  const { agents, checks } = useAgents(loaded?.harnesses, refreshStart, fail);
  const start = useMemo<AppStart | undefined>(() => loaded && { ...loaded, harnesses: agents }, [loaded, agents]);

  useEffect(() => {
    const onHashChange = () => setPlace(readPlace());
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  const isHome = !place.id;
  useEffect(() => {
    void refreshStart();
  }, [isHome, refreshStart]);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(""), ERROR_TIME);
    return () => clearTimeout(timer);
  }, [error]);

  if (!start)
    return (
      <main className="center">
        {error ? <p className="notice bad">{error}</p> : <p className="muted">Opening…</p>}
      </main>
    );
  const toast = error && (
    <div role="alert">
      <button className="toast" onClick={() => setError("")}>
        {error}
      </button>
    </div>
  );
  if (isHome)
    return (
      <>
        <Welcome start={start} checks={checks} onError={fail} onChange={() => void refreshStart()} />
        {toast}
      </>
    );
  return (
    <Paper
      key={place.id}
      place={place}
      start={start}
      checks={checks}
      refreshStart={refreshStart}
      fail={fail}
      error={error}
    >
      {toast}
    </Paper>
  );
}

interface PaperProps {
  place: Place;
  start: AppStart;
  checks: AgentChecks;
  refreshStart(): Promise<unknown>;
  fail(error: unknown): void;
  error: string;
  children: ReactNode;
}

function Paper({ place, start, checks, refreshStart, fail, error, children }: PaperProps) {
  const { id, page } = place;
  const { state, open, isOffline, isMounted, refresh, watch } = usePaper(id, fail);
  const unsent = draftsIn(id);
  const drafts = useSyncExternalStore(unsent.subscribe, () => unsent.all);
  useEffect(() => {
    if (isOffline) return;
    saveAnswers(id, fail);
    void unsent.settleMoves();
  }, [id, unsent, isOffline, fail]);
  useEffect(() => {
    if (state && drafts) unsent.returnNotes(state);
  }, [state, unsent, drafts]);
  const [sides, setSides] = useState(() => remembered<Record<string, SideTabs>>(`rpp-tabs-${id}`, {}));
  const [roleOf, setRoleOf] = useState(() =>
    remembered<Record<string, string>>(`rpp-roles-${id}`, {}, "sessionStorage"),
  );
  const [panel, setPanel] = useState(() => remembered("rpp-panel", innerWidth > WIDE_SCREEN));
  const [lastThread, setLastThread] = useState("");
  useEffect(() => remember(`rpp-tabs-${id}`, sides), [id, sides]);
  useEffect(() => remember(`rpp-roles-${id}`, roleOf, "sessionStorage"), [id, roleOf]);
  useEffect(() => remember("rpp-panel", panel), [panel]);

  const threads = state?.threads ?? [];
  const main = threads.find((t) => t.main);
  const threadId = [place.threadId, lastThread].find((t) => threads.some((x) => x.id === t)) ?? main?.id ?? "";
  useEffect(() => {
    if (!threadId) return;
    watch(threadId);
    setLastThread(threadId);
  }, [threadId, watch]);

  const act = useCallback<AppContext["act"]>(
    (method, path, body, submission) =>
      call<never>(method, `projects/${id}${path ? `/${path}` : ""}`, body, submission).catch((e: unknown) => {
        fail(e);
        return undefined;
      }),
    [id, fail],
  );

  const context = useMemo<AppContext | undefined>(() => {
    if (!state || !main) return undefined;
    const go = (to: Page, thread = threadId) => {
      if (to === "room" && matchMedia(COVERED).matches) setPanel(false);
      location.hash = `#/${id}/${to}${to === "room" && thread ? `/${thread}` : ""}`;
    };
    const setSide = (thread: string, change: Partial<SideTabs>) =>
      setSides((all) => ({ ...all, [thread]: { ...(all[thread] ?? START_TABS), ...change } }));
    const openTab = (thread: string, tab: string, line?: number) => {
      setSides((all) => ({ ...all, [thread]: { ...withTab(all[thread] ?? START_TABS, tab), line } }));
      setPanel(true);
    };
    const setRole = (thread: string, roleId: string) => setRoleOf((all) => ({ ...all, [thread]: roleId }));
    const openSideChat = (thread: string, parentId: string) => {
      go("room", parentId);
      openTab(parentId, `chat:${thread}`);
    };
    return {
      start,
      checks,
      refreshStart,
      state,
      open,
      threadId,
      main,
      watch,
      go,
      fail,
      act,
      refresh,
      drafts,
      setDraft: (key, change) => unsent.change(key, change),
      side: sides[threadId] ?? START_TABS,
      setSide,
      openSideChat,
      panel,
      setPanel,
      follow: async (chat) => {
        if (!chat || !isMounted.current) return;
        await refresh();
        if (!isMounted.current) return;
        watch(chat.threadId);
        if (chat.roleId) setRole(chat.threadId, chat.roleId);
        if (chat.parentId) openSideChat(chat.threadId, chat.parentId);
        else go("room", chat.threadId);
        focusBox(boxKey(chat.threadId, chat.roleId ?? "moderator"));
      },
      openFile: (path, line) => {
        go("room");
        openTab(threadId, `file:${path}`, line);
      },
      roleOf: Object.fromEntries(
        Object.entries(roleOf).filter(([, roleId]) => start.settings.team.some((r) => r.id === roleId)),
      ),
      setRole,
    };
  }, [
    start,
    checks,
    state,
    open,
    threadId,
    main,
    drafts,
    unsent,
    sides,
    roleOf,
    panel,
    id,
    watch,
    refresh,
    refreshStart,
    fail,
    act,
    isMounted,
  ]);

  const paths = (state?.files ?? []).map((f) => f.path).join("\n");
  const openFile = useRef(context?.openFile);
  openFile.current = context?.openFile;
  const paperFiles = useMemo(
    () => ({
      projectId: id,
      paths: paths ? paths.split("\n") : [],
      open: (path: string, line?: number) => openFile.current?.(path, line),
    }),
    [id, paths],
  );

  if (!context)
    return (
      <main className="center">
        {error ? (
          <>
            <p className="notice bad">{error}</p>
            <a className="button" href="#/">
              All papers
            </a>
          </>
        ) : (
          <p className="muted">Opening…</p>
        )}
      </main>
    );
  const View = PAGES[page];
  return (
    <AppProvider value={context}>
      <PaperFiles value={paperFiles}>
        <div className="shell">
          <Sidebar page={page} isOffline={isOffline} />
          <main className={`page at-${page}`}>
            <View />
          </main>
          <PolicyDialog />
          {children}
        </div>
      </PaperFiles>
    </AppProvider>
  );
}
