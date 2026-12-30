import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { Access, ChatState, Proposal, Question, Role, Task, Thread } from "../../../model.ts";
import { ACCESS_LEVELS, ACCESS_NAMES, accessOf } from "../../../model.ts";
import { findQuestion, numberOf, withoutHint } from "../../../questionnaire.ts";
import { useApp } from "../context.ts";
import type { Draft, Picks } from "../drafts.ts";
import { boxKey, draftsIn, hasMessage, isBeingAnswered, NO_DRAFT, questionOf, refOf } from "../drafts.ts";
import type { IconName } from "../ui/Icon.tsx";
import { Icon, IconButton } from "../ui/Icon.tsx";
import type { MenuAt } from "../ui/Menu.tsx";
import { below, Menu } from "../ui/Menu.tsx";
import { answeringFor, noPicks, outgoing, toggle } from "./answering.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { CommentBox } from "./Quotes.tsx";
import { SuggestionCard } from "./SuggestionCard.tsx";
import { Unsure } from "./Unsure.tsx";

const ACCESS_NOTES: Record<Access, string> = {
  read: "Reads and talks. Changes nothing.",
  ask: "Asks before commands and file changes.",
  edits: "Edits files, asks before other actions.",
  auto: "The agent's own check approves routine actions.",
  full: "Runs commands and edits anywhere on this computer without asking.",
};
const MAX_ROWS = 10;
/** The suggestion in view in each chat, until a newer one comes. Another view of the chat starts there. */
const inView = new Map<string, { newest: string; index: number }>();

function useWaitingSuggestions(thread: Thread, role: Role, isBusy: boolean) {
  const { proposals } = useApp().state.project;
  if (role.kind !== "moderator") return [];
  const turnTime = new Map(proposals.map((p) => [p.turn, p.at]));
  return proposals
    .filter((p) => p.status === "open" && p.threadId === thread.id && !(p.revising && isBusy))
    .sort((a, b) => (turnTime.get(b.turn) ?? "").localeCompare(turnTime.get(a.turn) ?? ""));
}

function useOptionKeys(
  proposal: Proposal | undefined,
  picks: Picks,
  wrap: HTMLDivElement | null,
  onPick: (picks: Picks) => void,
) {
  useEffect(() => {
    if (!proposal || !wrap) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const digit = Number(/^Digit([1-9])$/.exec(e.code)?.[1]);
      if (!digit || digit > proposal.options.length || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]"))
        return;
      const field = (e.target as HTMLElement).closest("input, textarea, select");
      const isOurs = field
        ? e.altKey && field === wrap.querySelector(".composer > textarea")
        : !e.altKey && document.querySelector(".ask-card")?.closest(".composer-wrap") === wrap;
      if (!isOurs) return;
      e.preventDefault();
      onPick(toggle(proposal, picks, digit - 1));
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  });
}

function Chip({
  icon,
  title,
  removeLabel,
  onRemove,
  children,
}: {
  icon?: IconName;
  title?: string;
  removeLabel: string;
  onRemove(): void;
  children: ReactNode;
}) {
  return (
    <span className="chip" title={title}>
      {icon && <Icon name={icon} />}
      {children}
      <IconButton name="close" label={removeLabel} onClick={onRemove} />
    </span>
  );
}

function TaskChip({ job, questions, onRemove }: { job: Task; questions: Question[]; onRemove(): void }) {
  const [question, more] = questions;
  const title = questions.map((q) => `${numberOf(q.id)} ${q.text}`).join("\n") || job.about;
  return (
    <Chip icon="spark" title={title} removeLabel="Do not start this" onRemove={onRemove}>
      {question && !more ? (
        <>
          {job.id === "discuss" ? "Discuss" : job.title} <b>{numberOf(question.id)}</b>
          <span className="cut">{withoutHint(question.text)}</span>
        </>
      ) : (
        <span className="cut">
          {job.title}
          {questions.length > 0 && ` (${questions.length})`}
        </span>
      )}
    </Chip>
  );
}

function placeholderFor(
  role: Role,
  thread: Thread,
  {
    job,
    draft,
    topic,
    hasPick,
  }: { job: Task | undefined; draft: Draft; topic: Proposal | undefined; hasPick: boolean },
) {
  if (hasPick) return "Add a note, or leave this blank to use the selected answer";
  if (job?.role === "reviewer") return "Press Enter to start";
  if (job) return `${job.note ?? "Say what you have in mind"}, or just press Enter to start`;
  if (draft.quotes.length) return "Add a message, or just send your comments";
  if (topic) return `Pick an option above, or reply about ${numberOf(topic.questionId)}`;
  return `Message ${role.name} in ${thread.title}`;
}

export function Composer({
  thread,
  role,
  chat,
  onSent,
}: {
  thread: Thread;
  role: Role;
  chat: ChatState;
  onSent(): void;
}) {
  const { state, start, act, drafts, setDraft } = useApp();
  const unsent = draftsIn(state.project.id);
  const key = boxKey(thread.id, role.id);
  const draft = drafts[key] ?? NO_DRAFT;
  const { task, quotes, added, areSuggestionsFolded = false } = draft;
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const [isPickingModel, setPickingModel] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [at, setAt] = useState(() => inView.get(key));
  const [comment, setComment] = useState<{ index: number; x: number; y: number }>();

  const waiting = useWaitingSuggestions(thread, role, chat.busy);
  const newest = waiting[0]?.id ?? "";
  const index = at?.newest === newest ? Math.min(at.index, Math.max(0, waiting.length - 1)) : 0;
  const showSuggestion = (value: number) => {
    const next = { newest, index: value };
    inView.set(key, next);
    setAt(next);
  };

  const job = start.tasks.find((t) => t.id === task?.id);
  const answerTo = (p: Proposal | undefined) => (p && state.project.answers[p.questionId]?.text) ?? "";
  const shown = areSuggestionsFolded || job ? undefined : waiting[index];
  const shownRef = shown ? refOf(shown) : "";
  const shownPicks = draft.picks?.[shownRef] ?? noPicks;
  const isSending = isBeingAnswered(drafts, shownRef);
  const offered = isSending ? "" : shownRef;
  useEffect(() => void unsent.onScreen.set(key, offered), [unsent, key, offered]);
  const setPicks = (value: Picks) => {
    const seen = value.chosen.length ? (shownPicks.base ?? answerTo(shown)) : undefined;
    setDraft(key, (now) => ({
      picks: { ...now.picks, [shownRef]: { ...value, base: seen } },
      about: hasMessage(now) ? now.about : undefined,
    }));
  };
  useOptionKeys(isSending ? undefined : shown, shownPicks, wrap, setPicks);

  const answering = answeringFor(draft, job, isSending ? undefined : shown, state.project.proposals);
  const { about, topic, proposal, picks, isNote } = answering;
  const hasPick = picks.chosen.length > 0;
  const isBlocked = Boolean(proposal && isBeingAnswered(drafts, refOf(proposal)));
  const message = isBlocked
    ? undefined
    : outgoing(act, { thread, roleId: role.id, job }, draft, answering, answerTo(proposal));

  const submit = async () => {
    if (!message) return;
    await unsent.send(key, message.used, message.send, proposal && hasPick ? refOf(proposal) : undefined);
    onSent();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void submit();
  };

  const harness = start.harnesses.find((h) => h.id === role.harness);
  const modelName = harness?.status?.models.find((m) => m.id === role.model)?.name ?? (role.model || "Default model");
  const access = accessOf(role);
  const chooseAccess = (value: Access) => {
    const { harness: id, model, effort } = role;
    void act("PATCH", `threads/${thread.id}`, { models: { [role.id]: { harness: id, model, effort, access: value } } });
  };
  const accessItems = ACCESS_LEVELS.filter((id) => harness?.access.includes(id)).map((id) => ({
    label: ACCESS_NAMES[id],
    note: ACCESS_NOTES[id],
    checked: id === access,
    run: () => chooseAccess(id),
  }));
  const sendLabel = chat.busy ? "Queue message" : job ? "Start" : "Send";
  const isPickOnly = hasPick && about === offered;
  const hasTopicLine = Boolean(offered || about) && !isPickOnly;
  const hasChips = job || hasTopicLine || quotes.length > 0 || added.length > 0;

  const quoted = comment && quotes[comment.index];
  return (
    <div className="composer-wrap" ref={setWrap}>
      {isPickingModel && <ModelPicker role={role} thread={thread} onClose={() => setPickingModel(false)} />}
      <Unsure draft={draft} />
      <form className="composer" onSubmit={onSubmit}>
        {waiting.length > 0 && !job && (
          <SuggestionCard
            all={waiting}
            index={index}
            isFolded={areSuggestionsFolded}
            isSending={isSending}
            picks={shownPicks}
            onIndex={showSuggestion}
            onFold={() => setDraft(key, { areSuggestionsFolded: !areSuggestionsFolded })}
            onPick={setPicks}
          />
        )}
        {hasChips && (
          <div className="added">
            {job && (
              <TaskChip
                job={job}
                questions={(task?.questions ?? []).flatMap((id) => findQuestion(id) ?? [])}
                onRemove={() => setDraft(key, { task: undefined })}
              />
            )}
            {job?.role === "reviewer" && (
              <span className="muted small">Fresh reviewers get only the paper, no message.</span>
            )}
            {topic && !isPickOnly && (
              <span className="chip" title={findQuestion(topic.questionId)?.text}>
                About <b>{numberOf(topic.questionId)}</b>
              </span>
            )}
            {!topic && hasMessage(draft) && (offered || about) && (
              <span className="muted small">
                {about && `The suggestion for ${numberOf(questionOf(about))} is no longer open. `}This goes to the
                moderator.
              </span>
            )}
            {offered && !isPickOnly && (
              <button
                type="button"
                className="link small"
                onClick={() =>
                  setDraft(key, (now) => ({
                    about: offered === about ? "" : hasMessage(now) ? offered : undefined,
                  }))
                }
              >
                {offered === about ? "Answer the moderator" : `Reply about ${numberOf(questionOf(offered))}`}
              </button>
            )}
            {quotes.map((q, i) => (
              <Chip
                key={`${i}-${q.text}`}
                icon="quote"
                removeLabel="Remove this quote"
                onRemove={() => setDraft(key, { quotes: quotes.filter((_, x) => x !== i) })}
              >
                <button
                  type="button"
                  className="cut"
                  title={`${q.text}${q.comment ? `\n\nYour comment: ${q.comment}` : ""}`}
                  aria-label={`Edit the comment on: ${q.text.slice(0, 80)}`}
                  onClick={(e) => {
                    const { left, top } = e.currentTarget.getBoundingClientRect();
                    setComment({ index: i, x: left, y: top });
                  }}
                >
                  {q.comment || q.text}
                </button>
              </Chip>
            ))}
            {added.map((id) => (
              <Chip
                key={id}
                icon="chat"
                removeLabel="Do not add this chat"
                onRemove={() => setDraft(key, { added: added.filter((a) => a !== id) })}
              >
                <span className="cut">{state.threads.find((t) => t.id === id)?.title ?? "Chat"}</span>
              </Chip>
            ))}
          </div>
        )}
        <textarea
          id={`box-${key}`}
          aria-label={`Message ${role.name}`}
          placeholder={placeholderFor(role, thread, { job, draft, topic, hasPick: hasPick && isNote })}
          rows={Math.min(MAX_ROWS, Math.max(2, draft.text.split("\n").length))}
          value={draft.text}
          onChange={(e) => setDraft(key, { text: e.target.value })}
          onKeyDown={onKeyDown}
        />
        <div className="bar">
          <button
            type="button"
            className="model"
            aria-expanded={isPickingModel}
            onClick={() => setPickingModel(!isPickingModel)}
          >
            {harness?.name} · {modelName}
            {role.effort && ` · ${role.effort}`} <Icon name="down" />
          </button>
          {role.kind !== "reviewer" && (
            <button
              type="button"
              className={`model ${access === "full" ? "alert" : ""}`}
              aria-label={`Permissions: ${ACCESS_NAMES[access]}`}
              title="What this agent may do without asking"
              onClick={(e) => setMenu({ ...below(e), items: accessItems })}
            >
              <Icon name="shield" />
              {ACCESS_NAMES[access]} <Icon name="down" />
            </button>
          )}
          <span className="grow" />
          {chat.busy && (
            <button
              type="button"
              className="round"
              aria-label="Stop"
              title="Stop"
              onClick={() => void act("POST", `threads/${thread.id}/stop/${role.id}`, {})}
            >
              <Icon name="stop" />
            </button>
          )}
          {hasPick ? (
            <button className="button primary" disabled={!message}>
              {isNote && hasMessage(draft) ? "Send choice and note" : "Use this answer"}
            </button>
          ) : (
            <button className="round primary" aria-label={sendLabel} title={sendLabel} disabled={!message}>
              <Icon name="send" />
            </button>
          )}
        </div>
      </form>
      {menu && <Menu at={menu} onClose={() => setMenu(undefined)} />}
      {comment && quoted && (
        <CommentBox
          quote={quoted}
          at={comment}
          label="Save"
          box={key}
          onClose={() => setComment(undefined)}
          onDone={(text) => {
            setDraft(key, (now) => ({
              quotes: now.quotes.map((q, i) => (i === comment.index ? { ...q, comment: text } : q)),
            }));
            setComment(undefined);
          }}
        />
      )}
    </div>
  );
}
