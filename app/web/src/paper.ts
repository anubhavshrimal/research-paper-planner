import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatState, ProjectState, RoomEvent, ThreadState } from "../../model.ts";
import { call } from "./api.ts";

const REFRESH_DELAY = 80;
type ChatEvent = Exclude<RoomEvent, { type: "project" | "approvals" | "thread" }>;

function changeChat(chat: ChatState, event: ChatEvent): ChatState {
  const { messages } = chat;
  switch (event.type) {
    case "busy":
      return { ...chat, busy: event.busy, activity: event.activity };
    case "queue":
      return { ...chat, queue: event.queue };
    case "delta":
      return {
        ...chat,
        messages: messages.map((m) => (m.id === event.messageId ? { ...m, text: m.text + event.text } : m)),
      };
    case "message": {
      const isKnown = messages.some((m) => m.id === event.message.id);
      return {
        ...chat,
        messages: isKnown
          ? messages.map((m) => (m.id === event.message.id ? event.message : m))
          : [...messages, event.message],
      };
    }
  }
}

export function usePaper(id: string, fail: (error: unknown) => void) {
  const [state, setState] = useState<ProjectState>();
  const [open, setOpen] = useState<Record<string, ThreadState>>({});
  const [isOffline, setOffline] = useState(false);
  const isMounted = useRef(true);
  const watched = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    try {
      const next = await call<ProjectState>("GET", `projects/${id}`);
      if (isMounted.current) setState(next);
    } catch (error) {
      fail(error);
    }
  }, [id, fail]);

  const load = useCallback(
    async (threadId: string) => {
      try {
        const next = await call<ThreadState>("GET", `projects/${id}/threads/${threadId}`);
        if (isMounted.current) setOpen((all) => ({ ...all, [threadId]: next }));
      } catch (error) {
        watched.current.delete(threadId);
        if (isMounted.current) fail(error);
      }
    },
    [id, fail],
  );

  const watch = useCallback(
    (threadId: string) => {
      if (!threadId || watched.current.has(threadId)) return;
      watched.current.add(threadId);
      void load(threadId);
    },
    [load],
  );

  useEffect(() => {
    isMounted.current = true;
    const source = new EventSource(`/api/projects/${id}/events`);
    let timer = 0;
    source.onopen = () => {
      setOffline(false);
      void refresh();
      for (const threadId of watched.current) void load(threadId);
    };
    source.onerror = () => {
      setOffline(true);
      const isRefused = source.readyState === EventSource.CLOSED;
      if (isRefused) void refresh();
    };
    source.onmessage = ({ data }) => {
      const event = JSON.parse(data as string) as RoomEvent;
      if (event.type === "project") {
        clearTimeout(timer);
        timer = window.setTimeout(() => void refresh(), REFRESH_DELAY);
      } else if (event.type === "approvals") {
        setState((s) => s && { ...s, approvals: event.approvals });
      } else if (event.type === "thread") {
        if (watched.current.has(event.threadId)) void load(event.threadId);
      } else {
        setOpen((all) => {
          const thread = all[event.threadId];
          if (!thread) return all;
          const chats = thread.chats.map((c) => (c.roleId === event.roleId ? changeChat(c, event) : c));
          return { ...all, [event.threadId]: { ...thread, chats } };
        });
      }
    };
    // The author may have edited files in another program.
    const onFocus = () => void refresh();
    addEventListener("focus", onFocus);
    return () => {
      removeEventListener("focus", onFocus);
      isMounted.current = false;
      source.close();
      clearTimeout(timer);
    };
  }, [id, refresh, load]);

  return { state, open, isOffline, isMounted, refresh, watch };
}
