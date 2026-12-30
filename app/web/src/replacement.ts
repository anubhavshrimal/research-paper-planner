import { useEffect, useRef, useSyncExternalStore } from "react";
import { changedText } from "./changed.ts";
import { useApp } from "./context.ts";
import type { Replace } from "./unsaved.ts";
import { unsavedIn } from "./unsaved.ts";

/** Text that the author edits in place of `saved`. What they type and what they send is kept outside the page. */
export function useReplacement(key: string, saved: string, send: Replace) {
  const unsaved = unsavedIn(useApp().state.project.id);
  const typed = useSyncExternalStore(unsaved.subscribe, () => unsaved.of(key));
  const isEdited = typed !== undefined && (typed.text !== saved || typed.other !== undefined);
  const text = isEdited ? typed.text : saved;
  useEffect(() => unsaved.confirm(key, saved), [unsaved, key, saved]);
  return {
    text,
    isTyped: typed !== undefined,
    isEdited,
    other: typed?.other,
    change: (value: string) => unsaved.type(key, value, saved),
    discard: () => unsaved.discard(key),
    save: (value = text) => unsaved.save(key, value, saved, send),
  };
}

export function useTitle(key: string, what: string, saved: string, path: string) {
  const { act, refresh } = useApp();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const { text, isTyped, other, change, discard, save } = useReplacement(key, saved, async (title, base) => {
    const result = await act<{ other?: string }>("PATCH", path, { title, base });
    if (result && result.other === undefined) await refresh();
    return result && { other: result.other };
  });
  const leave = () => {
    if (!isTyped) return;
    const isKept = text.trim() && (other === undefined || confirm(changedText(what, other)));
    if (isKept) void save(text.trim());
    else discard();
  };
  // Text from before a reload, and a change from somewhere else, can find the author outside the field.
  const isNew = useRef(true);
  useEffect(() => {
    if ((isNew.current || other !== undefined) && document.activeElement !== field.current) leave();
    isNew.current = false;
  });
  return { field, text, change, discard, leave };
}
