import { rmSync } from "node:fs";
import type { Added, ProposalChoice, Queued, Quote, Settings, Typed } from "../../model.ts";
import { hasPaper, NO_PAPER, openProposals } from "../../model.ts";
import { findQuestion, numberOf } from "../../questionnaire.ts";
import { newId, now } from "../disk.ts";
import { checkBase, StoppedError, UserError } from "../errors.ts";
import type { Harness } from "../harness/types.ts";
import { Builds } from "../paper/builds.ts";
import { History } from "../paper/history.ts";
import type { Store } from "../paper/store.ts";
import type { Review } from "../team/tasks.ts";
import { findTask, reviewList, taskMessage } from "../team/tasks.ts";
import { Approvals } from "./approvals.ts";
import type { LiveChat } from "./chats.ts";
import { Chats, failComparison } from "./chats.ts";
import { handoff } from "./handoff.ts";
import { Policy } from "./policy.ts";
import { Rewinds } from "./rewind.ts";
import { shorten } from "./text.ts";
import { Threads } from "./threads.ts";
import type { SendOptions } from "./turn.ts";
import { runTurn } from "./turn.ts";

interface PostOptions {
  shown?: string;
  typed?: Typed;
  added?: string[];
  quotes?: Quote[];
  after?: string;
}
interface TaskOptions {
  note?: string;
  questions?: string[];
  added?: string[];
  quotes?: Quote[];
}
export class Room {
  readonly chats: Chats;
  readonly approvals: Approvals;
  readonly threads: Threads;
  readonly rewinds: Rewinds;
  readonly builds: Builds;
  readonly policy: Policy;
  private readonly store: Store;
  private readonly history: History;
  private readonly harnesses: Harness[];

  constructor(store: Store, harnesses: Harness[], settings: () => Settings) {
    this.store = store;
    this.harnesses = harnesses;
    this.history = new History(store);
    this.chats = new Chats(store, settings);
    this.builds = new Builds(store, (id) => this.chats.projectChanged(id));
    this.policy = new Policy(store, (id) => this.chats.projectChanged(id));
    this.approvals = new Approvals(this.chats);
    this.threads = new Threads(this.chats, this.approvals);
    this.rewinds = new Rewinds(this.chats, this.history);
  }

  post(projectId: string, threadId: string, roleId: string, text: string, options: PostOptions = {}) {
    this.chats.role(roleId);
    this.store.thread(projectId, threadId);
    const live = this.chats.open(projectId, threadId, roleId);
    const { shown = text, typed, added, quotes, after } = options;
    live.held = false;
    live.chat.queue.push({
      id: newId(),
      text,
      shown,
      typed,
      added: added?.length ? this.copyAdded(projectId, added) : undefined,
      quotes: quotes?.length ? quotes : undefined,
      after,
    });
    this.chats.queueChanged(live);
    this.sendNext(live);
  }

  private sendNext(live: LiveChat) {
    const item = live.chat.queue.find((q) => !q.failed);
    if (live.running || live.held || !item || item.after) return;
    live.chat.queue = live.chat.queue.filter((q) => q !== item);
    // The turn saves the chat when it has the message. Until then the message is in the saved queue.
    this.chats.showQueue(live);
    const { text, shown, typed, added, quotes } = item;
    this.send(live.projectId, live.threadId, live.roleId, text, { shown, typed, added, quotes }).catch(() => {});
  }

  private takeQueued(live: LiveChat, id: string): Queued {
    const item = live.chat.queue.find((q) => q.id === id);
    if (!item) throw new UserError("That message has already been sent.");
    live.chat.queue = live.chat.queue.filter((q) => q !== item);
    return item;
  }

  unqueue(projectId: string, threadId: string, roleId: string, id: string) {
    const live = this.chats.open(projectId, threadId, roleId);
    const item = this.takeQueued(live, id);
    this.chats.queueChanged(live);
    this.sendNext(live);
    return item;
  }

  sendNow(projectId: string, threadId: string, roleId: string, id: string) {
    const live = this.chats.open(projectId, threadId, roleId);
    const item = live.chat.queue.find((q) => q.id === id);
    if (item?.after) throw new UserError("This one needs the reviews. It starts when they finish.");
    if (item?.failed) {
      delete item.failed;
      item.after = newId();
      live.held = false;
      this.chats.queueChanged(live);
      return this.reviewFor(projectId, threadId, roleId, item.after);
    }
    live.chat.queue = [this.takeQueued(live, id), ...live.chat.queue];
    if (live.running) this.abort(live);
    live.held = false;
    this.chats.queueChanged(live);
    this.sendNext(live);
  }

  send(projectId: string, threadId: string, roleId: string, text: string, options: SendOptions = {}): Promise<string> {
    const { chats } = this;
    chats.role(roleId);
    const [quote] = options.quotes ?? [];
    this.wake(projectId, threadId, options.from ? "" : (options.shown ?? text) || quote?.comment || quote?.text || "");
    const live = chats.open(projectId, threadId, roleId);
    live.running++;
    chats.busyChanged(live);
    if (live.running === 1) chats.projectChanged(projectId);
    const { stops } = live;
    const turn = live.lastTurn.then(() => {
      if (live.stops !== stops) throw new StoppedError();
      return runTurn(
        {
          chats,
          approvals: this.approvals,
          builds: this.builds,
          policy: this.policy,
          history: this.history,
          harnesses: this.harnesses,
          send: this.send.bind(this),
        },
        live,
        text,
        options,
      );
    });
    live.lastTurn = turn
      .catch(() => {})
      .finally(() => {
        live.running--;
        live.activity = "";
        chats.busyChanged(live);
        if (!live.running) chats.projectChanged(projectId);
        this.sendNext(live);
      });
    return turn;
  }

  build(projectId: string, canDownload: boolean) {
    const start = () => void this.builds.start(projectId, { canDownload }).catch(console.error);
    if (this.policy.isConfirmed(projectId)) return start();
    void this.policy
      .confirm(projectId)
      .then((isConfirmed) => isConfirmed && !this.builds.isRunning(projectId) && start())
      .catch(console.error);
  }

  private wake(projectId: string, threadId: string, text: string) {
    const before = this.store.thread(projectId, threadId);
    const { settledAt, canUndo, ...thread } = before;
    const title = thread.unnamed && shorten(text);
    if (title) {
      thread.title = title;
      delete thread.unnamed;
    }
    if (canUndo) rmSync(this.store.undoPath(projectId, threadId), { force: true });
    this.store.writeThread(projectId, { ...thread, updatedAt: now() });
    if (settledAt || canUndo || thread.title !== before.title) this.chats.threadChanged(projectId, threadId);
  }

  stop(projectId: string, threadId: string, roleId: string) {
    const live = this.chats.open(projectId, threadId, roleId);
    live.held = true;
    this.abort(live);
  }
  stopAll() {
    const buildsStopped = this.builds.stopAll();
    for (const live of this.chats.all()) {
      live.held = true;
      this.abort(live);
    }
    return buildsStopped;
  }
  private abort(live: LiveChat) {
    live.stops++;
    live.abort?.abort();
  }

  runTask(
    projectId: string,
    threadId: string,
    taskId: string,
    { note = "", questions = [], added, quotes }: TaskOptions = {},
  ) {
    const task = findTask(taskId);
    if (task.needsPaper && !hasPaper(this.store.files(projectId))) throw new UserError(NO_PAPER);
    this.store.thread(projectId, threadId);
    if (task.role === "reviewer") return void this.review(projectId, threadId);
    const { text, shown } = taskMessage(task, questions, note.trim());
    const typed = { text: note.trim(), task: { id: taskId, questions } };
    const roleId = this.chats.settings().team.find((r) => r.kind === task.role)?.id ?? "moderator";
    if (task.id !== "judge") return this.post(projectId, threadId, roleId, text, { shown, typed, added, quotes });
    const batch = newId();
    this.post(projectId, threadId, roleId, text, { shown, typed, added, quotes, after: batch });
    this.reviewFor(projectId, threadId, roleId, batch);
  }

  private reviewFor(projectId: string, threadId: string, roleId: string, batch: string) {
    void this.review(projectId, threadId).then((reviews) => {
      this.release(this.chats.open(projectId, threadId, roleId), batch, reviews);
    });
  }

  private review(projectId: string, threadId: string): Promise<Review[]> {
    const { prompt } = findTask("review");
    const reviewers = this.chats.settings().team.filter((r) => r.kind === "reviewer");
    return Promise.all(
      reviewers.map(async ({ id, name }) => {
        const review: Review = { reviewer: name };
        const onReport = (path: string) => {
          review.report = path;
        };
        const typed = { text: "", task: { id: "review", questions: [] } };
        const options = { shown: "**Fresh review**", typed, fresh: true, onReport };
        try {
          await this.send(projectId, threadId, id, prompt, options);
        } catch (error) {
          review.error = (error as Error).message;
        }
        return review;
      }),
    );
  }
  private release(live: LiveChat, batch: string, reviews: Review[]) {
    const item = live.chat.queue.find((q) => q.after === batch);
    if (!item) return;
    if (reviews.some((r) => r.report)) {
      delete item.after;
      item.text += `\n\n${reviewList(reviews)}`;
    } else failComparison(item);
    this.chats.queueChanged(live);
    this.sendNext(live);
  }

  private copyAdded(projectId: string, ids: string[]): Added {
    const threads = ids.map((id) => this.store.thread(projectId, id));
    const blocks = threads.map(({ id, title }) => {
      const { chat } = this.chats.open(projectId, id, "moderator");
      const text = handoff(chat.messages.slice(chat.inherited), this.store.get(projectId), this.chats.name);
      return `<added_conversation title=${JSON.stringify(title)}>\nI had this conversation separately, and add it here so that you know what was said and what changed. Your teammates in this conversation have not seen it.\n\n${text || "(empty)"}\n</added_conversation>`;
    });
    return { ids, titles: threads.map((t) => t.title), text: blocks.join("\n\n") };
  }

  decide(projectId: string, proposalId: string, choice: ProposalChoice) {
    const project = this.store.get(projectId);
    const status = choice.action === "reopen" ? "rejected" : "open";
    const proposal = project.proposals.find((p) => p.id === proposalId && p.status === status);
    if (!proposal) throw new UserError("That suggestion is no longer waiting.");
    const { questionId } = proposal;
    const threads = this.store.threads(projectId);
    const threadId = (threads.find((t) => t.id === proposal.threadId) ?? threads.find((t) => t.main))?.id ?? "";

    switch (choice.action) {
      case "reply": {
        const { added, quotes } = choice;
        const reply = choice.text.trim();
        proposal.revising = true;
        this.store.save(project);
        const options = proposal.options.map((o, i) => `${i + 1}. (${this.chats.name(o.from)}) ${o.text}`).join("\n");
        const message = `This is my reply to your suggested answers for question ${questionId} (${findQuestion(questionId)?.text}). I have not picked one. You suggested:\n\n${options}\n\nMy reply: ${reply || "see my comments on the quoted passages."}\n\nWork from my reply. When it leads to better wording, propose the answer again.`;
        const shown = `**About ${numberOf(questionId)}**\n\n${reply}`;
        const typed = { text: `About ${numberOf(questionId)}\n\n${reply}`.trim() };
        this.post(projectId, threadId, "moderator", message, { shown, typed, added, quotes });
        break;
      }
      case "accept": {
        const text = choice.text.trim();
        if (!text) throw new UserError("Write an answer first.");
        const note = choice.note?.trim() ?? "";
        const { quotes = [] } = choice;
        if (!note && !quotes.length) {
          const answer = project.answers[questionId]?.text ?? "";
          checkBase(answer, choice.base, text);
          Object.assign(proposal, { status: "accepted", text });
          this.store.setAnswer(projectId, questionId, text, proposal.by, proposal.threadId);
          this.store.save(project);
          break;
        }
        proposal.status = "rejected";
        this.store.save(project);
        const message = `For question ${questionId} I choose this wording:\n\n"${text}"\n\nBut take this into account: ${note || "my comments on the quoted passages."}\n\nRevise the wording and propose it again. Ask the advisors only if my note needs their view.`;
        const shown =
          `**${numberOf(questionId)}**, with a note\n\n> ${text.replaceAll("\n", "\n> ")}\n\n${note}`.trim();
        this.post(projectId, threadId, "moderator", message, { shown, quotes });
        break;
      }
      case "reject":
        proposal.status = "rejected";
        this.store.save(project, `The author rejected this suggestion for ${questionId}: "${proposal.text}"`);
        break;
      case "reopen":
        if (openProposals(project, questionId).some((p) => p.threadId === proposal.threadId))
          throw new UserError("A newer suggestion for this question is waiting. Decide on that one first.");
        Object.assign(proposal, { status: "open", revising: false });
        this.store.save(project, `The author brought back this suggestion for ${questionId}: "${proposal.text}"`);
    }
    this.chats.projectChanged(projectId);
    return { threadId };
  }
}
