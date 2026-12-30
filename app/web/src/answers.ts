import { useSyncExternalStore } from "react";
import type { EditStep } from "../../model.ts";
import { numberOf } from "../../questionnaire.ts";
import { call } from "./api.ts";
import { forget, remember, remembered, storedKeys } from "./storage.ts";

const SAVE_DELAY = 700;
// A page that closed may be reloading. It gets this long to take its own answers back before another tab does.
const RELOAD_TIME = 3000;

interface Typed {
  text: string;
  /** The saved answer that the author started from. */
  base: string;
  /** Tells the app that saves belong together, and which is the newest. */
  edit: EditStep;
}
export interface Edit extends Typed {
  status: "" | "Saving…" | "Saved" | "Not saved";
  /** When the paper had this text. Until the page shows that version, this text is the newest. */
  savedAt?: string;
  /** What someone else saved in the meantime. The author chooses. */
  other?: string;
}

// Each open page keeps its own unsaved answers and holds a lock while it lives.
// When it closes or reloads, the lock is free, and another page takes the answers over.
const PAGE = crypto.randomUUID();
const lockOf = (page: string) => `rpp-page-${page}`;
void navigator.locks.request(lockOf(PAGE), () => new Promise(() => {}));
const BEFORE_RELOAD = replacePage();

function replacePage() {
  try {
    const before = sessionStorage.getItem("rpp-page");
    sessionStorage.setItem("rpp-page", PAGE);
    return before;
  } catch {
    return null;
  }
}

const edits = new Map<string, Edit>();
const timers = new Map<string, number>();
const saving = new Set<string>();
const listeners = new Set<() => void>();
const waitingFor = new Set<string>();
const closedPages = new Set<string>();
let openProject = "";
let report: (error: unknown) => void = () => {};

const prefixOf = (projectId: string) => `rpp-answer-${projectId}/`;
const keyOf = (projectId: string, questionId: string) => prefixOf(projectId) + questionId;
const isUnsaved = (edit: Edit | undefined): edit is Edit => Boolean(edit && !edit.savedAt);

function show(key: string, edit: Edit | undefined) {
  if (edit) edits.set(key, edit);
  else edits.delete(key);
  if (isUnsaved(edit)) remember(`${key}/${PAGE}`, { text: edit.text, base: edit.base, edit: edit.edit });
  else forget(`${key}/${PAGE}`);
  for (const listener of listeners) listener();
}

export function saveAnswer(projectId: string, questionId: string) {
  const key = keyOf(projectId, questionId);
  clearTimeout(timers.get(key));
  timers.delete(key);
  const edit = edits.get(key);
  if (isUnsaved(edit) && edit.other === undefined && !saving.has(key)) void send(projectId, questionId, key, edit);
}

async function send(projectId: string, questionId: string, key: string, sent: Edit) {
  const { text, base, edit } = sent;
  const latest = () => edits.get(key) ?? sent;
  saving.add(key);
  show(key, { ...sent, status: "Saving…" });
  try {
    const path = `projects/${projectId}/answers/${questionId}`;
    const { savedAt, other } = await call<{ savedAt: string; other?: string }>("PUT", path, { text, base, edit });
    if (other !== undefined) {
      show(key, { ...latest(), status: "Not saved", other });
      const where = `Answer ${numberOf(questionId)} also changed somewhere else.`;
      report(new Error(`${where} Choose which one to keep on the Questions page.`));
    } else if (latest().text === text) show(key, { ...latest(), status: "Saved", savedAt });
    else show(key, { ...latest(), base: text });
  } catch (error) {
    show(key, { ...latest(), status: "Not saved" });
    report(error);
    return;
  } finally {
    saving.delete(key);
  }
  if (!timers.has(key)) saveAnswer(projectId, questionId);
  takeOver();
}

export function changeAnswer(projectId: string, questionId: string, text: string, shown: string) {
  const key = keyOf(projectId, questionId);
  const now = edits.get(key);
  const typed = isUnsaved(now) ? now : { base: shown, edit: { id: crypto.randomUUID(), step: 0 } };
  show(key, { ...typed, edit: { ...typed.edit, step: typed.edit.step + 1 }, text, status: "" });
  clearTimeout(timers.get(key));
  timers.set(
    key,
    window.setTimeout(() => saveAnswer(projectId, questionId), SAVE_DELAY),
  );
}

export function keepMine(projectId: string, questionId: string) {
  const key = keyOf(projectId, questionId);
  const { other = "", ...edit } = edits.get(key) as Edit;
  show(key, { ...edit, base: other });
  saveAnswer(projectId, questionId);
}
export function takeOther(projectId: string, questionId: string) {
  show(keyOf(projectId, questionId), undefined);
  takeOver();
}

/** Takes over what closed pages left unsaved. An answer with unsaved text here has to wait until that is saved. */
function takeOver() {
  for (const name of storedKeys(prefixOf(openProject))) {
    const [, questionId = "", page = ""] = name.split("/");
    const key = keyOf(openProject, questionId);
    const typed = remembered<Typed | undefined>(name, undefined);
    if (!closedPages.has(page) || !typed || isUnsaved(edits.get(key))) continue;
    show(key, { ...typed, status: "" });
    forget(name);
    saveAnswer(openProject, questionId);
  }
}

function waitFor(name: string) {
  const [, , page = ""] = name.split("/");
  if (page === PAGE || waitingFor.has(page)) return;
  waitingFor.add(page);
  const take = () => {
    closedPages.add(page);
    takeOver();
  };
  void navigator.locks
    .request(lockOf(page), () => {})
    .then(() => setTimeout(take, page === BEFORE_RELOAD ? 0 : RELOAD_TIME));
}

/** Saves what is still unsaved in this paper, also from pages that closed before they could. */
export function saveAnswers(projectId: string, onError: (error: unknown) => void) {
  openProject = projectId;
  report = onError;
  const names = storedKeys(prefixOf(projectId));
  for (const name of names) {
    const [, questionId = "", page] = name.split("/");
    if (page === PAGE) saveAnswer(projectId, questionId);
    else waitFor(name);
  }
  takeOver();
}

addEventListener("storage", ({ key: name }) => {
  if (openProject && name?.startsWith(prefixOf(openProject))) waitFor(name);
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const useEdit = (projectId: string, questionId: string) =>
  useSyncExternalStore(subscribe, () => edits.get(keyOf(projectId, questionId)));
