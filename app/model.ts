export const HARNESS_IDS = ["claude", "codex", "kiro", "antigravity"] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];
export const ROLE_KINDS = ["moderator", "advisor", "explorer", "citations", "writer", "reviewer"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];
export const ROLE_ID = /^[a-z]+(-\d+)?$/;

export const ACCESS_LEVELS = ["read", "ask", "edits", "auto", "full"] as const;
export type Access = (typeof ACCESS_LEVELS)[number];
export const ACCESS_NAMES: Record<Access, string> = {
  read: "Read only",
  ask: "Supervised",
  edits: "Auto-accept edits",
  auto: "Auto",
  full: "Full access",
};
const DEFAULT_ACCESS: Record<RoleKind, Access> = {
  moderator: "read",
  advisor: "read",
  citations: "read",
  reviewer: "read",
  explorer: "edits",
  writer: "edits",
};

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export interface Role {
  id: string;
  kind: RoleKind;
  name: string;
  harness: HarnessId;
  model: string;
  effort: string;
  instructions: string;
  access?: Access;
}

export const accessOf = ({ kind, access }: Pick<Role, "kind" | "access">): Access =>
  kind === "reviewer" ? "read" : (access ?? DEFAULT_ACCESS[kind]);
export const canTake = (agent: Pick<HarnessInfo, "access">, role: Pick<Role, "kind" | "access">) =>
  agent.access.includes(accessOf(role));

export type Rules = Record<string, string>;
export interface Settings {
  team: Role[];
  rules: { every: Rules; venues: Record<string, Rules> };
  favourites: string[];
}
export interface RuleChange {
  guide: string;
  text: string;
  base: string;
}
/** Each change names what it replaces, so that two tabs never undo each other's work. */
export interface SettingsChange {
  team?: { roles: Role[]; base: Role[] };
  /** Without a venue, the rule is for every paper. */
  rule?: RuleChange & { venue?: string };
  favourite?: { key: string; isOn: boolean };
}

interface Answer {
  text: string;
  at: string;
  by: string;
  threadId?: string;
  before?: string;
  edit?: EditStep;
}
/** Where a stretch of typing had got to when it was saved. */
export interface EditStep {
  id: string;
  step: number;
}
interface Option {
  from: string;
  text: string;
}
export interface Proposal {
  id: string;
  questionId: string;
  text: string;
  reason: string;
  options: Option[];
  many: boolean;
  by: string;
  at: string;
  status: "open" | "accepted" | "rejected";
  revising?: boolean;
  threadId: string;
  turn: string;
}
/** What the author does with a suggestion. */
export type ProposalChoice =
  | { action: "accept"; text: string; note?: string; quotes?: Quote[]; base?: string }
  | { action: "reply"; text: string; added?: string[]; quotes?: Quote[] }
  | { action: "reject" }
  | { action: "reopen" };
export interface Decision {
  text: string;
  reason: string;
  rejected: string;
  at: string;
}

export interface Project {
  id: string;
  title: string;
  venue: string;
  rules: Rules;
  createdAt: string;
  updatedAt: string;
  answers: Record<string, Answer>;
  proposals: Proposal[];
  decisions: Decision[];
  log: { seq: number; text: string }[];
  example?: boolean;
  /** When the author confirmed that they reviewed the AI guidelines of a venue. */
  aiPolicy?: Record<string, string>;
}

export const openProposals = ({ proposals }: Project, questionId: string) =>
  proposals.filter((p) => p.questionId === questionId && p.status === "open");

export interface Thread {
  id: string;
  title: string;
  /** It takes its title from the first message. */
  unnamed?: true;
  createdAt: string;
  updatedAt: string;
  settledAt?: string;
  main?: boolean;
  parentId?: string;
  forkedFrom?: string;
  models: Record<string, ModelChoice>;
  /** "files" when the chat is back already. */
  canUndo?: boolean | "files";
}
export interface ModelChoice {
  harness: HarnessId;
  model: string;
  effort: string;
  access?: Access;
}

export interface Quote {
  from: string;
  text: string;
  comment: string;
}
/** A task that waits in a message box, and the questions it is about. */
export interface DraftTask {
  id: string;
  questions: string[];
}
/** What the author had typed, when the chat shows something else. */
export interface Typed {
  text: string;
  task?: DraftTask;
}
export const MAX_QUOTE = 8000;

export interface Message {
  id: string;
  from: string;
  text: string;
  at: string;
  status: "working" | "done" | "stopped" | "error";
  turn: string;
  ask?: { to: string; reply: string; at?: string };
  proposalId?: string;
  show?: { path: string; title: string; height: number };
  added?: string[];
  quotes?: Quote[];
  via?: { harness: HarnessId; model: string };
  typed?: Typed;
}

export interface TurnRecord {
  id: string;
  at: string;
  endedAt?: string;
  harness: HarnessId;
  cwd: string;
  session?: string;
  cursor?: string;
  shared?: boolean;
  seen: number;
  access?: Access;
  snapshot?: string;
  askedBy?: string;
}

export interface Queued {
  id: string;
  text: string;
  shown: string;
  typed?: Typed;
  added?: Added;
  quotes?: Quote[];
  /** The reviews this comparison waits for. */
  after?: string;
  /** Those reviews never finished. The author can run them again. */
  failed?: boolean;
}
export interface Added {
  ids: string[];
  titles: string[];
  text: string;
}

export interface Chat {
  roleId: string;
  turns: TurnRecord[];
  messages: Message[];
  queue: Queued[];
  news: string[];
  inherited: number;
}
export interface ChatState {
  roleId: string;
  messages: Message[];
  queue: Queued[];
  inherited: number;
  busy: boolean;
  activity: string;
}
export interface ThreadState {
  thread: Thread;
  chats: ChatState[];
}
export interface ThreadInfo extends Thread {
  busy: boolean;
  waiting: boolean;
  empty: boolean;
}

export interface Approval {
  id: string;
  threadId: string;
  roleId: string;
  title: string;
  detail: string;
  always?: string;
}
export interface Check {
  level: "problem" | "warning";
  text: string;
}
export interface FileEntry {
  path: string;
  size: number;
  at: string;
}
export interface Question {
  id: string;
  text: string;
  guideTitle: string;
  guide: string;
}
export interface Part {
  id: string;
  title: string;
  intro: string;
  groups: { title: string; questions: Question[] }[];
}
export interface Venue {
  name: string;
  pages: number;
  columns: number;
  culture: string;
  criteria: string[];
  standsOut: string[];
  rejections: string[];
  tips: string[];
}
export interface Task {
  id: string;
  group: string;
  title: string;
  about: string;
  role: RoleKind;
  prompt: string;
  note?: string;
  needsPaper?: boolean;
  hidden?: boolean;
}
export interface HarnessInfo {
  id: HarnessId;
  name: string;
  path: string;
  hint: string;
  access: readonly Access[];
}
export interface HarnessStatus {
  version: string;
  models: { id: string; name: string }[];
  problem?: string;
}

export const LATEX_ENGINES = ["latexmk", "tectonic", "docker"] as const;
export type LatexEngine = (typeof LATEX_ENGINES)[number];
export const LATEX_NAMES: Record<LatexEngine, string> = {
  latexmk: "latexmk",
  tectonic: "Tectonic",
  docker: "TeX Live in Docker",
};
export const NATIVE_BUILD =
  "LaTeX can read any file on this computer that you can read, so build only papers whose authors you trust.";
export const BUILT_PDF = "build/paper.pdf";
export const BUILD_LOG = "build/build.log";

export interface BuildProblem {
  text: string;
  file?: string;
  line?: number;
}
export interface BuildResult {
  at: string;
  status: "done" | "failed" | "stopped";
  engine?: LatexEngine;
  pages?: number;
  problems: BuildProblem[];
}
export interface BuildState {
  isRunning: boolean;
  last?: BuildResult;
  /** The build that made the PDF. It is old once the paper has changed. */
  pdf?: BuildResult & { isOld: boolean };
}

export const hasPaper = (files: FileEntry[]) => files.some((f) => /^paper\/.*\.(tex|pdf)$/.test(f.path));
export const NO_PAPER = "There is no paper to review yet. Draft it first, or put a PDF in the paper's paper folder.";

export interface GuideInfo {
  id: string;
  title: string;
  builtIn: string;
}

/** What going back would undo. */
export interface Changes {
  files: string[];
  answers: string[];
  decisions: boolean;
  suggestions: number;
}
/** What the author saw before going back. If it no longer holds, they see the new state first. */
export interface Seen {
  chat: string;
  files: string;
}
export interface RewindPreview {
  message: Typed & { quotes: Quote[] };
  /** Later messages in this chat, which go too. */
  later: number;
  /** Null when there is no saved copy of the files. */
  changes: Changes | null;
  seen: Seen;
}
export interface LostChanges extends Changes {
  /** The snapshot that still has all of this. */
  state: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  venue: string;
  updatedAt: string;
  answered: number;
  example: boolean;
}
export interface Start {
  tasks: Task[];
  harnesses: HarnessInfo[];
  settings: Settings;
  projects: ProjectSummary[];
  unsupported: string[];
  home: string;
}
export interface ProjectState {
  project: Project;
  files: FileEntry[];
  build: BuildState;
  checks: Check[];
  folder: string;
  threads: ThreadInfo[];
  approvals: Approval[];
  /** Something waits until the author has reviewed the AI guidelines of the venue. */
  /** The id of the open question about the AI guidelines. */
  policyAsked?: string;
}

export type RoomEvent =
  | { type: "message"; threadId: string; roleId: string; message: Message }
  | { type: "delta"; threadId: string; roleId: string; messageId: string; text: string }
  | { type: "busy"; threadId: string; roleId: string; busy: boolean; activity: string }
  | { type: "queue"; threadId: string; roleId: string; queue: Queued[] }
  | { type: "thread"; threadId: string }
  | { type: "approvals"; approvals: Approval[] }
  | { type: "project" };
