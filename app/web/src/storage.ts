/** Shared by every tab, or kept by one tab until it closes. */
export type Area = "localStorage" | "sessionStorage";

export function remembered<T>(key: string, fallback: T, area: Area = "localStorage"): T {
  try {
    return (JSON.parse(window[area].getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: unknown, area: Area = "localStorage") {
  try {
    window[area].setItem(key, JSON.stringify(value));
  } catch {}
}

export function forget(key: string, area: Area = "localStorage") {
  try {
    window[area].removeItem(key);
  } catch {}
}

export function storedKeys(prefix: string, area: Area = "localStorage") {
  try {
    return Object.keys(window[area]).filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

/** Browsers tell the other tabs about a change of localStorage, and not the tab that made it. */
export function onOtherTab(listener: (key: string) => void) {
  addEventListener("storage", ({ key }) => key && listener(key));
}
