import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import type { Page, Route } from "@playwright/test";
import { test as base, expect } from "@playwright/test";
import { createApp } from "../../server/http/app.ts";
import { Store } from "../../server/paper/store.ts";
import { Fake, tempHome } from "../helpers.ts";

process.env.RPP_LATEX_PATH = resolve(import.meta.dirname, "../fakes/latexmk.ts");
const SITE = resolve(import.meta.dirname, "../../..");
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
};

export async function hold(page: Page, url: string, ...methods: string[]) {
  const held: Route[] = [];
  let isHolding = true;
  await page.route(url, (route) =>
    isHolding && methods.includes(route.request().method()) ? void held.push(route) : route.fallback(),
  );
  const release = async () => {
    isHolding = false;
    await Promise.all(held.splice(0).map((route) => route.continue()));
  };
  return { held, release };
}

export class Planner {
  readonly claude = new Fake("claude");
  readonly codex = new Fake("codex");
  readonly app = createApp({ store: new Store(tempHome()), harnesses: [this.claude, this.codex] });
  readonly page: Page;
  url = "";
  id = "";
  constructor(page: Page) {
    this.page = page;
  }

  async start() {
    this.url = `http://127.0.0.1:${await this.app.listen(0)}`;
    await this.page.goto(`${this.url}/?key=${this.app.key}`);
  }

  async openPaper(title = "Bird calls") {
    this.id = this.app.store.create(title, "neurips").id;
    await this.goto("room");
    await expect(this.box("Moderator")).toBeVisible();
  }

  async openExample() {
    const response = await this.request("POST", "example", {});
    await expect(response).toBeOK();
    this.id = (await response.json()).id;
    await this.goto("room");
    await expect(this.box("Moderator")).toBeVisible();
  }

  async goto(page: string) {
    await this.page.goto(`${this.url}/#/${this.id}/${page}`);
  }

  /** What another program with the key could ask the app. */
  request(method: string, path: string, data: object) {
    return this.page.request.fetch(`${this.url}/api/${path}`, { method, data, headers: { Origin: this.url } });
  }

  get project() {
    return this.app.store.get(this.id);
  }
  threads() {
    return this.app.room.threads.list(this.id);
  }
  box(role: string) {
    return this.page.getByRole("textbox", { name: `Message ${role}` }).first();
  }
  get chips() {
    return this.page.locator(".talk .composer .chip");
  }
  get panel() {
    return this.page.locator(".panel");
  }

  async say(text: string, role = "Moderator") {
    await this.box(role).fill(text);
    await this.box(role).press("Enter");
  }

  task(title: string) {
    return this.page
      .locator(".card.task")
      .filter({ has: this.page.getByRole("heading", { name: title, exact: true }) });
  }
  async pickTask(title: string, place: RegExp) {
    await this.goto("tasks");
    await this.task(title)
      .getByRole("button", { name: /^Choose where/ })
      .click();
    await this.page.getByRole("menuitem", { name: place }).click();
  }
  row(title: string) {
    return this.page.locator(".trow").filter({ has: this.page.getByRole("button", { name: title, exact: true }) });
  }

  async choosePlace(button: string, place: RegExp | string) {
    await this.page
      .getByRole("button", { name: `Choose where: ${button}` })
      .first()
      .click();
    await this.page.getByRole("menuitem", { name: place }).click();
  }
}

export const test = base.extend<{ planner: Planner; site: string; errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
  planner: async ({ page }, use) => {
    const planner = new Planner(page);
    await planner.start();
    await use(planner);
    planner.app.close();
  },
  site: async ({}, use) => {
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://site").pathname;
      const file = join(SITE, path === "/" ? "index.html" : path);
      if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
      createReadStream(file).pipe(res);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    server.close();
  },
});

export { expect };
