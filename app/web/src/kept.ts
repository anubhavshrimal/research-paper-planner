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
  private readonly areaOf: Kind<T>["areaOf"];
  private readonly listeners = new Set<() => void>();

  constructor(projectId: string, storage: PageStorage, { areaOf, read }: Kind<T>) {
    this.prefix = `rpp-draft-${projectId}/`;
    this.storage = storage;
    this.areaOf = areaOf;
    const load = (name: string) => {
      if (!name.startsWith(this.prefix)) return;
      const key = name.slice(this.prefix.length);
      const area = areaOf(key);
      if (area) this.show(key, read(storage.remembered(name, undefined, area), this.all[key]));
    };
    for (const area of ["localStorage", "sessionStorage"] as const) storage.storedKeys(this.prefix, area).forEach(load);
    storage.onOtherTab(load);
  }

  private show(key: string, value: T | undefined) {
    const { [key]: _, ...others } = this.all;
    this.all = value ? { ...this.all, [key]: value } : others;
    for (const listener of this.listeners) listener();
  }

  set(key: string, value: T | undefined, isStored = Boolean(value)) {
    if (isStored) this.storage.remember(this.prefix + key, value, this.areaOf(key));
    else this.storage.forget(this.prefix + key, this.areaOf(key));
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
