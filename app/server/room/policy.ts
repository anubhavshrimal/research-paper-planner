import { venueName } from "../../questionnaire.ts";
import { newId, now } from "../disk.ts";
import { UserError } from "../errors.ts";
import type { Store } from "../paper/store.ts";

export const NOT_CONFIRMED =
  "This did not start, because you have not confirmed that you reviewed the AI guidelines. Review them, and try again.";

type Answer = (isConfirmed: boolean) => void;
interface Question {
  id: string;
  answers: Set<Answer>;
}

/** Before agents write a paper or the app builds it, the author confirms that they reviewed the AI guidelines. */
export class Policy {
  private readonly store: Store;
  private readonly changed: (projectId: string) => void;
  private readonly waiting = new Map<string, Question>();

  constructor(store: Store, changed: (projectId: string) => void) {
    this.store = store;
    this.changed = changed;
  }

  isConfirmed(projectId: string) {
    const { venue, aiPolicy } = this.store.get(projectId);
    return Boolean(aiPolicy?.[venue]);
  }
  /** The id of the open question. */
  asked(projectId: string) {
    return this.waiting.get(projectId)?.id;
  }

  /** Waits for the author, unless they confirmed this venue before. */
  confirm(projectId: string, signal?: AbortSignal): Promise<boolean> {
    if (this.isConfirmed(projectId)) return Promise.resolve(true);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const question = this.waiting.get(projectId) ?? { id: newId(), answers: new Set() };
      const { answers } = question;
      const onStop = () => {
        answers.delete(answer);
        if (!answers.size && this.asked(projectId) === question.id) this.waiting.delete(projectId);
        this.changed(projectId);
        resolve(false);
      };
      const answer: Answer = (isConfirmed) => {
        signal?.removeEventListener("abort", onStop);
        resolve(isConfirmed);
      };
      signal?.addEventListener("abort", onStop, { once: true });
      answers.add(answer);
      this.waiting.set(projectId, question);
      this.changed(projectId);
    });
  }

  /** `asked` and `venue` are the ones that the author saw. */
  answer(projectId: string, asked: string | undefined, venue: string, isConfirmed: boolean) {
    const project = this.store.get(projectId);
    if (isConfirmed && venue !== project.venue)
      throw new UserError(`The venue is ${venueName(project.venue)} now. Review its AI guidelines first.`);
    // Another tab can still show a question that was answered before.
    if (!isConfirmed && asked !== this.asked(projectId)) return;
    if (isConfirmed) {
      project.aiPolicy = { ...project.aiPolicy, [venue]: now() };
      this.store.save(project);
    }
    this.end(projectId, isConfirmed);
  }

  /** The author may have confirmed the new venue before. */
  venueChanged(projectId: string) {
    if (this.isConfirmed(projectId)) this.end(projectId, true);
  }

  end(projectId: string, isConfirmed: boolean) {
    const answers = this.waiting.get(projectId)?.answers ?? [];
    this.waiting.delete(projectId);
    for (const answer of answers) answer(isConfirmed);
    this.changed(projectId);
  }
}
