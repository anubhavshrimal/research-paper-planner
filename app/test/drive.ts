// Opens the app in a browser with pretend agents and temporary papers, and runs a file with your steps.
// The verify skill in .agents/skills/ shows such a file. Without one, the app stays open until you press Ctrl+C.
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { chromium } from "@playwright/test";
import { Planner } from "./e2e/fixtures.ts";

export interface Drive {
  page: Page;
  planner: Planner;
  shot(name: string): Promise<void>;
}

const steps = process.argv[2];
const shots = resolve(import.meta.dirname, "../node_modules/.cache/shots");
if (!existsSync(join(import.meta.dirname, "../dist/index.html"))) {
  console.error("Build the interface first: npx vite build");
  process.exit(1);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(15_000);
page.on("pageerror", (error) => {
  console.error(`Error in the page: ${error.message}`);
  process.exitCode = 1;
});
const planner = new Planner(page);
await planner.start();

async function shot(name: string) {
  mkdirSync(shots, { recursive: true });
  const path = join(shots, `${name}.png`);
  await page.screenshot({ path });
  console.log(path);
}

if (steps) {
  try {
    const run = (await import(pathToFileURL(resolve(steps)).href)) as { default(drive: Drive): Promise<void> };
    await run.default({ page, planner, shot });
    console.log(process.exitCode ? "The steps ran, but the page had errors." : "The steps ran without errors.");
  } catch (error) {
    console.error(error);
    await shot("failed");
    process.exitCode = 1;
  }
} else {
  await planner.openExample();
  console.log(`${planner.url}/?key=${planner.app.key}\nPapers: ${planner.app.store.home}\nPress Ctrl+C to stop.`);
  await new Promise(() => {});
}
await browser.close();
planner.app.close();
process.exit();
