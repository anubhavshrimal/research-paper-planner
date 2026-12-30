export const changedText = (what: string, now: string) =>
  `${what} changed in the meantime. It is now:\n\n${now || "(empty)"}\n\nReplace it with yours?`;

/** Saves over `base`. If someone else changed it, the author sees that version and decides. False when they keep it. */
export async function replace<T>(
  what: string,
  base: string,
  save: (base: string) => Promise<(T & { other?: string }) | undefined>,
) {
  let over = base;
  while (true) {
    const saved = await save(over);
    if (saved?.other === undefined) return saved;
    over = saved.other;
    if (!confirm(changedText(what, over))) return false;
  }
}
