export class UserError extends Error {}

/** Someone else changed what the author is about to replace. The page shows `now`, and the author decides again. */
export class ChangedError extends Error {
  readonly now: unknown;
  constructor(now: unknown) {
    super("This changed in the meantime.");
    this.now = now;
  }
}
/** Text may replace what the author started from. When it is saved already, saving it again is fine. */
export function checkBase(now: string, base: string | undefined, text: string) {
  if (base !== undefined && ![base, text].includes(now)) throw new ChangedError(now);
}

export class StoppedError extends UserError {
  constructor() {
    super("Stopped.");
  }
}
