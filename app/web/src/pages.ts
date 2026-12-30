/** Each open page holds a lock while it lives. The browser frees the lock when the page closes or reloads. */
export type Pages = Pick<typeof import("./pages.ts"), "PAGE" | "whenClosed">;

export const PAGE: string = crypto.randomUUID();
const lockOf = (page: string) => `rpp-page-${page}`;

export const holdPage = () => void navigator.locks.request(lockOf(PAGE), () => new Promise(() => {}));

export const whenClosed = async (page: string) => {
  await navigator.locks.request(lockOf(page), () => {});
};
