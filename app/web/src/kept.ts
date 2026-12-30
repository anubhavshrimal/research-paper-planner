import type { Area } from "./storage.ts";

export type PageStorage = typeof import("./storage.ts");

interface Kind<T> {
  /** Undefined for a key of another kind. */
  areaOf(key: string): Area | undefined;
  /** What an entry becomes when this page opens, or when another tab changes it. */
  read(stored: Partial<T> | undefined, now?: T): T | undefined;
}

/**
 * What the author typed in one paper and the app does not have yet. It is outside the page, so it survives a change of
 * page and a reload. Each entry is stored apart, so tabs with different chats open never write over each other.
 */
export class Kept<T extends object> {
  all: Readonly<Record<string, T>> = {};
  private readonly prefix: string;
  private readonly storage: PageStorage;
  private readonly kind: Kind<T>;
  /** What was in the storage when this page last looked. */
  private readonly lastStored = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(projectId: string, storage: PageStorage, kind: Kind<T>) {
    this.prefix = `rpp-draft-${projectId}/`;
    this.storage = storage;
    this.kind = kind;
    this.refresh();
    storage.onOtherTab((name) => name.startsWith(this.prefix) && this.load(name.slice(this.prefix.length)));
  }

  /** Reads what other tabs changed, without waiting until the browser tells this one. */
  refresh() {
    const names = (["localStorage", "sessionStorage"] as const).flatMap((area) =>
      this.storage.storedKeys(this.prefix, area),
    );
    for (const key of new Set([...names.map((name) => name.slice(this.prefix.length)), ...Object.keys(this.all)]))
      this.load(key);
  }

  private load(key: string) {
    if (!this.kind.areaOf(key)) return;
    const before = this.lastStored.get(key);
    const stored = this.look(key);
    // When the storage is full or off, only this page has the newest text.
    if (this.lastStored.get(key) !== before) this.show(key, this.kind.read(stored, this.all[key]));
  }

  private look(key: string) {
    const stored = this.storage.remembered<Partial<T> | undefined>(this.prefix + key, undefined, this.kind.areaOf(key));
    if (stored) this.lastStored.set(key, JSON.stringify(stored));
    else this.lastStored.delete(key);
    return stored;
  }

  private show(key: string, value: T | undefined) {
    const { [key]: _, ...others } = this.all;
    this.all = value ? { ...this.all, [key]: value } : others;
    for (const listener of this.listeners) listener();
  }

  set(key: string, value: T | undefined, isStored = Boolean(value)) {
    if (isStored) this.storage.remember(this.prefix + key, value, this.kind.areaOf(key));
    else this.storage.forget(this.prefix + key, this.kind.areaOf(key));
    this.look(key);
    this.show(key, value);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export function onePerPaper<T>(create: (projectId: string) => T) {
  const all = new Map<string, T>();
  return (projectId: string) => {
    const one = all.get(projectId) ?? create(projectId);
    all.set(projectId, one);
    return one;
  };
}
