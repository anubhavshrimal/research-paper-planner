import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const DOCS = readdirSync(join(import.meta.dirname, "../../../site/docs")).map((name) => `/site/docs/${name}`);

async function download(page: Page) {
  await page.getByText("Download", { exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "JSON, for the app" }).click(),
  ]);
  return file.path();
}

test("a paper moves from the website to the app and back", async ({ planner, site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.getByRole("textbox", { name: "Working title" }).fill("Night birds");
  await page.getByText("Manage papers and venue").click();
  await page.getByRole("combobox", { name: "Venue" }).selectOption("acl");
  await page.getByRole("textbox", { name: /^1\.1\D/ }).fill("Birds are hard to hear");
  await page.getByRole("tab", { name: /^Final checks/ }).click();
  await page.getByRole("textbox", { name: /^3\.5\D/ }).fill("Yes, on loud sites");
  const fromSite = await download(page);

  await page.goto(planner.url);
  await page.locator("input[type=file]").setInputFiles(fromSite);
  await expect(page.getByRole("heading", { name: "Questions" }).first()).toBeVisible();
  planner.id = planner.app.store.list()[0]?.id ?? "";
  expect(planner.project).toMatchObject({ title: "Night birds", venue: "acl" });
  expect(Object.entries(planner.project.answers).map(([id, a]) => [id, a.text])).toEqual([
    ["q1_1", "Birds are hard to hear"],
    ["q3_5", "Yes, on loud sites"],
  ]);
  await page.getByRole("textbox", { name: /^1\.2\D/ }).fill("Cities grow");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const [fromApp] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Export" }).click(),
  ]);

  await page.goto(`${site}/questionnaire.html`);
  await page.getByText("Manage papers and venue").click();
  await page.locator("input[type=file]").setInputFiles(await fromApp.path());
  await expect(page.getByRole("textbox", { name: /^1\.2\D/ })).toHaveValue("Cities grow");
  await expect(page.getByRole("combobox", { name: "Venue" })).toHaveValue("acl");
  const again = JSON.parse(readFileSync(await download(page), "utf8")) as { answers: unknown };
  expect(again.answers).toEqual(planner.app.store.exportAnswers(planner.id).answers);
});

test("the website and the app show the same questions, numbers and groups", async ({ planner, site, page }) => {
  await planner.openPaper();
  await planner.goto("questions");
  const read = async () => {
    const seen: string[] = [];
    for (const tab of ["Idea", "Sections", "Final checks"]) {
      await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
      seen.push(
        ...(await page
          .locator(".question label:visible, section > h2:visible, section .ghead h2:visible")
          .allInnerTexts()),
      );
    }
    return seen;
  };
  await expect(page.locator(".question").first()).toBeVisible();
  const app = await read();
  await page.goto(`${site}/questionnaire.html`);
  expect(await read()).toEqual(app);
  expect(app.length).toBeGreaterThan(49);
});

test("papers in the format of the public website are kept", async ({ site, page }) => {
  await page.goto(site);
  await page.evaluate(() => {
    localStorage.setItem(
      "questionnaires",
      JSON.stringify({ "My old paper": { paperTitle: "My old paper", answers: { q1_1: "Kept" } } }),
    );
    localStorage.setItem("questionnairesList", JSON.stringify(["My old paper"]));
    localStorage.setItem("currentQuestionnaire", "My old paper");
  });
  await page.reload();
  await page.getByRole("link", { name: "My old paper" }).click();
  await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toHaveValue("Kept");
  await page.getByRole("textbox", { name: /^1\.2\D/ }).fill("New");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toHaveValue("Kept");
  await expect(page.getByRole("textbox", { name: /^1\.2\D/ })).toHaveValue("New");
});

test("several papers live side by side in the browser", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  const papers = page.getByRole("combobox", { name: "Your papers" });
  page.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Second" : undefined));
  await page.getByRole("textbox", { name: /^1\.1\D/ }).fill("First answer");
  await page.getByText("Manage papers and venue").click();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(papers.locator("option:checked")).toHaveText("Second");
  await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toHaveValue("");
  await papers.selectOption({ label: "Untitled Research" });
  await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toHaveValue("First answer");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(papers.getByRole("option")).toHaveText(["Second"]);
  const alert = page.waitForEvent("dialog", (d) => d.type() === "alert");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  expect((await alert).message()).toMatch(/not a questionnaire download/);
  await expect(papers.getByRole("option")).toHaveText(["Second"]);
});

test("guidance follows the question in use", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.getByRole("button", { name: "Guidance for 1.1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Defining Your Central Problem" })).toBeVisible();
  await page.getByRole("textbox", { name: /^1\.2\D/ }).focus();
  await expect(page.getByRole("heading", { name: "Why Your Problem Matters" })).toBeVisible();
  await page.getByRole("button", { name: "Close guidance" }).click();
  await expect(page.getByRole("complementary")).toBeHidden();
  await expect(page.getByRole("button", { name: "Guidance for 1.2", exact: true })).toBeFocused();
});

for (const width of [1440, 390])
  test(`nothing shows above the questionnaire tabs on a ${width} pixel screen`, async ({ site, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${site}/questionnaire.html`);
    await page.getByRole("textbox", { name: /^1\.9\D/ }).scrollIntoViewIfNeeded();
    const bottom = await page.locator(".top").evaluate((e) => e.getBoundingClientRect().bottom);
    expect(await page.locator("#tabs").evaluate((e) => e.getBoundingClientRect().top)).toBe(bottom);
  });

test("a downloaded questionnaire is named after its paper", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  const nameFor = async (title: string, format: string) => {
    await page.getByRole("textbox", { name: "Working title" }).fill(title);
    await page.getByText("Download", { exact: true }).click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: format }).click(),
    ]);
    return file.suggestedFilename();
  };
  expect(await nameFor("Birds: who/what sings?", "JSON, for the app")).toBe("Birds who what sings.json");
  expect(await nameFor("夜の鳥", "Markdown")).toBe("夜の鳥.md");
  expect(await nameFor("...", "Markdown")).toBe("research_paper_questionnaire.md");
});

test("a download has the name the paper got in another tab", async ({ site, page, context }) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.locator("#title").fill("Traffic");
  await expect(page.getByRole("status")).toHaveText("Saved");
  const other = await context.newPage();
  await other.goto(page.url());
  await holdAutosave(other);
  await other.locator("#q1_1").fill("When can we hear the call?");
  await page.locator("#title").fill("City birds");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await other.getByText("Download", { exact: true }).click();
  const [file] = await Promise.all([
    other.waitForEvent("download"),
    other.getByRole("button", { name: "Markdown", exact: true }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("City birds.md");
});

for (const width of [1440, 390, 320]) {
  test(`the website fits a ${width} pixel screen`, async ({ site, page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/questionnaire.html", ...DOCS]) {
      await page.goto(site + path);
      if (path === "/questionnaire.html" && width === 390) {
        await expect(page.getByRole("textbox", { name: /^1\.1\D/ })).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test("a blank questionnaire keeps the start link, an answered one can be resumed", async ({ site, page }) => {
  await page.goto(site);
  await page.getByRole("link", { name: "Open the questionnaire" }).click();
  await page.getByRole("link", { name: "Research Paper Planner" }).click();
  await page.getByRole("link", { name: "Open the questionnaire" }).click();
  const first = page.getByRole("textbox", { name: /^1\.1\D/ });
  await first.fill("Can we hear the call?");
  await page.getByRole("link", { name: "Research Paper Planner" }).click();
  await page.getByRole("link", { name: "Continue with Untitled Research" }).click();
  await expect(first).toHaveValue("Can we hear the call?");
});

test("the questionnaire tabs and guidance work with the keyboard", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  const idea = page.getByRole("tab", { name: /^Idea/ });
  await idea.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^Sections/ })).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: /^Sections/ })).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: /^Final checks/ })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(idea).toBeFocused();
  await page.keyboard.press("Tab");
  const guide = page.getByRole("button", { name: "Guidance for 1.1", exact: true });
  await expect(guide).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Close guidance" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(guide).toBeFocused();
});

test("the landing page copies the four installation commands", async ({ site, page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(site);
  await page.getByRole("link", { name: "Install the app" }).click();
  await expect(page.getByRole("heading", { name: "Install the app" })).toBeInViewport();
  await page.getByRole("button", { name: "Copy commands" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "git clone https://github.com/anubhavshrimal/research-paper-planner.git\ncd research-paper-planner/app\nnpm install\nnpm start",
  );
});

test("a reader without JavaScript sees the app and reaches the docs", async ({ site, browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(site);
    await expect(page.getByRole("img", { name: /^The app with the example paper open/ })).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
    await page.getByRole("link", { name: "Read how to get started" }).click();
    await expect(page.locator("#commands")).toContainText("npm start");
    await page.getByRole("link", { name: "Questionnaire", exact: true }).click();
    const notice = page.locator("noscript p");
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText("Enable JavaScript to fill in the questionnaire and download your answers.");
  } finally {
    await page.close();
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1440, 390]) {
    test(`every ${colorScheme} picture of the landing page loads at its size on a ${width} pixel screen`, async ({
      site,
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const outside: string[] = [];
      page.on("request", (request) => {
        if (!request.url().startsWith(site)) outside.push(request.url());
      });
      await page.goto(site);
      const pictures = page.locator("picture img");
      expect(await pictures.count()).toBeGreaterThan(8);
      for (const picture of await pictures.all()) {
        const height = await picture.evaluate((img) => img.clientHeight);
        const source = await picture.evaluate(async (img: HTMLImageElement) => {
          img.loading = "eager";
          await img.decode();
          return img.currentSrc;
        });
        expect(source).toMatch(new RegExp(`-${colorScheme}\\.webp$`));
        expect(await picture.evaluate((img) => img.clientHeight), `${source} moves the page`).toBe(height);
      }
      expect(outside).toEqual([]);
    });
  }
}

for (const [width, height] of [
  [1280, 720],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`each feature fits a ${width} by ${height} window with its heading, text and clip`, async ({ site, page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(site);
    const bottomOfMenu = await page.locator(".top").evaluate((menu) => menu.getBoundingClientRect().bottom);
    const edges = new Set<string>();
    const features = await page.locator(".feature").all();
    expect(features).toHaveLength(13);
    for (const feature of features) {
      await feature.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
      const name = await feature.getByRole("heading").textContent();
      for (const part of [feature.locator("header"), feature.locator(".clip")]) {
        const box = await part.boundingBox();
        if (!box) throw new Error(`${name} is not shown`);
        expect(box.y, `${name} is under the menu`).toBeGreaterThan(bottomOfMenu);
        expect(box.y + box.height, `${name} ends below the window`).toBeLessThan(height);
      }
      const clip = await feature.locator(".clip").boundingBox();
      edges.add(`${clip?.x} ${clip?.width}`);
    }
    expect([...edges], "all clips have the same edges").toHaveLength(1);
  });
}

test("a link to a section stops with its heading below the menu", async ({ site, page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const place of ["index.html#control", "index.html#install", "site/docs/write.html#pdf"]) {
    await page.goto(`${site}/${place}`);
    const menu = await page.locator(".top").boundingBox();
    const target = await page.locator(`#${place.split("#")[1]}`).boundingBox();
    expect(target?.y, place).toBeGreaterThan(menu?.height ?? 0);
    expect(target?.y, place).toBeLessThan(360);
  }
});

test.describe("clips on the landing page", () => {
  // The test browser cannot decode these videos, so it only pretends to play them.
  test.beforeEach(async ({ page }) => {
    await page.route("**/*.mp4", () => {});
    await page.addInitScript(() => {
      const playing = new WeakSet<HTMLMediaElement>();
      Object.defineProperty(HTMLMediaElement.prototype, "paused", {
        get() {
          return !playing.has(this);
        },
      });
      HTMLMediaElement.prototype.play = async function () {
        playing.add(this);
        this.dispatchEvent(new Event("playing"));
      };
      HTMLMediaElement.prototype.pause = function () {
        if (playing.delete(this)) this.dispatchEvent(new Event("pause"));
      };
    });
  });
  const film = { name: /: the film$/ };
  const questions = { name: /^(Play|Pause): Answer 49 questions/ };

  test("a clip loads near the screen, plays while it is visible, and can be paused", async ({ site, page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(site);
    await expect(page.getByRole("button", film)).toHaveAccessibleName(/^Pause/);
    await expect(page.locator("video[src$='14-guides-dark.mp4']")).toHaveCount(0);

    await page.getByRole("button", questions).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", questions)).toHaveAccessibleName(/^Pause/);
    await expect(page.locator("video[src$='01-questions-dark.mp4']")).toHaveCount(1);
    await expect(page.getByRole("button", film)).toHaveAccessibleName(/^Play/);

    await page.getByRole("button", questions).press("Enter");
    await expect(page.getByRole("button", questions)).toHaveAccessibleName(/^Play/);
    await page.getByRole("heading", { name: "How it works" }).scrollIntoViewIfNeeded();
    await page.getByRole("button", questions).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", questions)).toHaveAccessibleName(/^Play/);
  });

  test("one clip at a time plays", async ({ site, page }) => {
    // Tall enough for several clips.
    await page.setViewportSize({ width: 390, height: 2400 });
    await page.goto(site);
    await expect(page.getByRole("button", { name: /^Pause/ })).toHaveCount(1);
    await page.getByRole("button", questions).click();
    await expect(page.getByRole("button", { name: /^Pause/ })).toHaveAccessibleName(/Answer 49 questions/);
  });

  test("on a narrow screen a tap shows the clip on the whole screen", async ({ site, page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(site);
    await page.getByRole("button", { name: "Full screen: Answer 49 questions about your paper" }).click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("src")))
      .toMatch(/01-questions-light/);
    await page.evaluate(() => document.exitFullscreen());
    await expect(page.locator("video[controls]")).toHaveCount(0);
  });

  test("with reduced motion a clip waits until the reader plays it", async ({ site, page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(site);
    await expect(page.getByRole("button", film)).toHaveAccessibleName(/^Play/);
    await expect(page.locator("video")).toHaveCount(0);
    await page.getByRole("button", film).click();
    await expect(page.getByRole("button", film)).toHaveAccessibleName(/^Pause/);
  });
});

test("blocked storage still lets a researcher download partial answers", async ({ site, page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
  });
  await page.goto(`${site}/questionnaire.html`);
  await expect(page.getByRole("status")).toContainText("download a copy");
  await page.getByRole("textbox", { name: /^1\.1\D/ }).fill("Can a recorder hear the bird?");
  const file = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(file).toMatchObject({
    paperTitle: "Untitled Research",
    venue: "arxiv",
    answers: { q1_1: "Can a recorder hear the bird?" },
  });
  expect(Object.keys(file.answers)).toHaveLength(49);
});

test("the old address of the install page leads to the docs", async ({ site, page }) => {
  await page.goto(`${site}/site/install.html#import`);
  await expect(page).toHaveURL(`${site}/site/docs/index.html#import`);
  await expect(page.getByRole("heading", { name: "Create or import a paper" })).toBeInViewport();
});

test("the docs play a clip beside the feature it shows", async ({ site, page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto(`${site}/site/docs/control.html`);
  await page.getByRole("link", { name: "Go back to an earlier message" }).click();
  await expect(page.getByRole("button", { name: "Play: Go back to an earlier message" })).toBeVisible();
  const poster = page.getByRole("img", { name: /^The app asks how to go back/ });
  await expect(poster).toBeInViewport();
  expect(await poster.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(
    0,
  );
});

test("the docs select the commands when clipboard access fails", async ({ site, page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await page.goto(`${site}/site/docs/index.html`);
  await page.getByRole("button", { name: "Copy commands" }).click();
  await expect(page.getByRole("button", { name: "Commands selected" })).toBeVisible();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(await page.locator("#commands").textContent());
});

async function holdAutosave(page: Page) {
  await page.clock.install();
  await page.evaluate(() => {
    const browser: Window = window;
    const timer = browser.setTimeout.bind(browser);
    browser.setTimeout = (fn, delay, ...args) => timer(fn, delay === 500 ? 60000 : delay, ...args);
  });
}

test("downloads combine another tab's saved answers with pending edits here", async ({ site, page, context }) => {
  const other = await context.newPage();
  await page.goto(`${site}/questionnaire.html`);
  await other.goto(page.url());
  await holdAutosave(page);
  await page.locator("#q1_2").fill("An edit still in this tab");
  await other.locator("#q1_1").fill("An answer saved elsewhere");
  await expect(other.getByRole("status")).toHaveText("Saved");
  const pending = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(pending.answers).toMatchObject({ q1_1: "An answer saved elsewhere", q1_2: "An edit still in this tab" });
  await page.getByText("Download", { exact: true }).click();
  const [markdown] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Markdown" }).click(),
  ]);
  const text = readFileSync(await markdown.path(), "utf8");
  expect(text).toContain("An answer saved elsewhere");
  expect(text).toContain("An edit still in this tab");
  await page.pdf();
  await expect(page.locator("#print")).toContainText("An answer saved elsewhere");
  await expect(page.locator("#print")).toContainText("An edit still in this tab");
  await page.clock.fastForward(61000);
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.locator("#q1_1")).toHaveValue("An answer saved elsewhere");
  const saved = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(saved.answers).toEqual(pending.answers);
});

test("renaming a paper in one tab keeps the other tab's pending answer on the same paper", async ({
  site,
  page,
  context,
}) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.locator("#title").fill("Traffic");
  await expect(page.getByRole("status")).toHaveText("Saved");
  const other = await context.newPage();
  await other.goto(page.url());
  await holdAutosave(other);
  await other.locator("#q1_1").fill("When can we hear the call?");
  await page.locator("#title").fill("City birds");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await other.clock.fastForward(61000);
  await expect(other.getByRole("status")).toHaveText("Saved");
  await other.reload();
  await other.getByText("Manage papers and venue").click();
  await expect(other.getByRole("combobox", { name: "Your papers" }).getByRole("option")).toHaveText(["City birds"]);
  await expect(other.locator("#q1_1")).toHaveValue("When can we hear the call?");
});

async function seedPublishedPapers(page: Page, site: string) {
  await page.goto(site);
  await page.evaluate(() => {
    localStorage.setItem(
      "questionnaires",
      JSON.stringify({
        Birds: { paperTitle: "Birds", answers: { q1_1: "Bird calls" } },
        Traffic: { paperTitle: "Traffic", venue: "acl", answers: { q1_2: "Street noise" } },
      }),
    );
    localStorage.setItem("questionnairesList", JSON.stringify(["Traffic"]));
    localStorage.setItem("currentQuestionnaire", "Traffic");
  });
}

test("two tabs migrate every published paper once, including a paper missing from the old list", async ({
  site,
  page,
  context,
}) => {
  await seedPublishedPapers(page, site);
  const other = await context.newPage();
  await Promise.all([page, other].map((tab) => tab.goto(`${site}/questionnaire.html`)));
  for (const tab of [page, other]) {
    await expect(tab.locator("#title")).toHaveValue("Traffic");
    await expect(tab.locator("#q1_2")).toHaveValue("Street noise");
    await tab.getByText("Manage papers and venue").click();
    await expect(tab.locator("#papers option")).toHaveText(["Traffic", "Birds"]);
  }
  const id = await page.locator("#papers").inputValue();
  await page.locator("#title").fill("Masked calls");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(other.locator("#title")).toHaveValue("Masked calls");
  expect(await other.locator("#papers").inputValue()).toBe(id);
  await other.locator("#papers").selectOption({ label: "Birds" });
  await expect(other.locator("#q1_1")).toHaveValue("Bird calls");
  await other.reload();
  await expect(other.locator("#title")).toHaveValue("Birds");
});

for (const afterWrite of [false, true]) {
  test(`migration recovers when interrupted ${afterWrite ? "after" : "before"} the catalog write`, async ({
    site,
    page,
  }) => {
    await seedPublishedPapers(page, site);
    await page.addInitScript((after) => {
      if (sessionStorage.getItem("interrupted")) return;
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "rpp.papers.v1") {
          put.call(sessionStorage, "interrupted", "yes");
          if (after) put.call(this, key, value);
          throw new DOMException("Interrupted write", "QuotaExceededError");
        }
        return put.call(this, key, value);
      };
    }, afterWrite);
    await page.goto(`${site}/questionnaire.html`);
    await expect(page.getByRole("status")).toContainText("download a copy");
    const file = JSON.parse(readFileSync(await download(page), "utf8"));
    expect(file).toMatchObject({ paperTitle: "Traffic", venue: "acl", answers: { q1_2: "Street noise" } });
    await page.reload();
    await page.getByText("Manage papers and venue").click();
    await expect(page.locator("#papers option")).toHaveText(["Traffic", "Birds"]);
    await page.locator("#papers").selectOption({ label: "Birds" });
    await expect(page.locator("#q1_1")).toHaveValue("Bird calls");
  });
}

test("a deleted paper stays deleted when another tab has pending text", async ({ site, page, context }) => {
  await seedPublishedPapers(page, site);
  await page.goto(`${site}/questionnaire.html`);
  const other = await context.newPage();
  await other.goto(page.url());
  await holdAutosave(other);
  await other.locator("#q1_1").fill("Keep this before closing");
  await page.getByText("Manage papers and venue").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await other.clock.fastForward(61000);
  await expect(other.getByRole("status")).toContainText("deleted in another tab");
  const file = JSON.parse(readFileSync(await download(other), "utf8"));
  expect(file.answers.q1_1).toBe("Keep this before closing");
  await other.reload();
  await other.getByText("Manage papers and venue").click();
  await expect(other.locator("#papers option")).toHaveText(["Birds"]);
});

async function writePublishedAnswer(page: Page, answer: string) {
  await page.evaluate((text) => {
    const papers = JSON.parse(localStorage.getItem("questionnaires") ?? "{}");
    papers.Traffic.answers.q1_2 = text;
    localStorage.setItem("questionnaires", JSON.stringify(papers));
  }, answer);
}

test("an edit from a tab still running the published site survives migration", async ({ site, page, context }) => {
  await seedPublishedPapers(page, site);
  const older = await context.newPage();
  await older.goto(site);
  await page.goto(`${site}/questionnaire.html`);
  await expect(page.locator("#title")).toHaveValue("Traffic");
  await page.locator("#q1_2").fill("Edited after the move");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await writePublishedAnswer(older, "Late edit from the published page");
  await page.getByText("Manage papers and venue").click();
  await expect(page.locator("#papers option")).toHaveText(["Traffic", "Birds", "Traffic (older tab)"]);
  await expect(page.locator("#q1_2")).toHaveValue("Edited after the move");
  await page.locator("#papers").selectOption({ label: "Traffic (older tab)" });
  await expect(page.locator("#q1_2")).toHaveValue("Late edit from the published page");
  await page.reload();
  await page.getByText("Manage papers and venue").click();
  await expect(page.locator("#papers option")).toHaveCount(3);
});

test("blocking all storage leaves the questionnaire usable and its download intact", async ({ site, page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.goto(site);
  await page.getByRole("link", { name: "Open the questionnaire" }).click();
  await expect(page.getByRole("status")).toContainText("download a copy");
  await page.locator("#q1_1").fill("Text for the download");
  const exported = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(exported.answers.q1_1).toBe("Text for the download");
});

test("two edits of the same answer survive reload until the author chooses a version", async ({
  site,
  page,
  context,
}) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.locator("#q1_1").fill("Starting answer");
  await expect(page.getByRole("status")).toHaveText("Saved");
  const other = await context.newPage();
  await other.goto(page.url());
  await holdAutosave(page);
  await page.locator("#q1_1").fill("What can we hear near traffic?");
  await other.locator("#q1_1").fill("How many calls does traffic mask?");
  await expect(other.getByRole("status")).toHaveText("Saved");
  const pending = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(pending.answers.q1_1).toContain("What can we hear near traffic?");
  expect(pending.answers.q1_1).toContain("How many calls does traffic mask?");
  await page.clock.fastForward(61000);
  await other.reload();
  const choices = other.getByRole("group", { name: /Question 1\.1/ });
  await expect(choices).toContainText("What can we hear near traffic?");
  await expect(choices).toContainText("How many calls does traffic mask?");
  const file = JSON.parse(readFileSync(await download(other), "utf8"));
  expect(file.answers.q1_1).toContain("What can we hear near traffic?");
  expect(file.answers.q1_1).toContain("How many calls does traffic mask?");
  await choices.getByText("What can we hear near traffic?", { exact: true }).locator("..").getByRole("button").click();
  await expect(choices).toBeHidden();
  await page.reload();
  await expect(page.locator("#q1_1")).toHaveValue("What can we hear near traffic?");
  const chosen = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(chosen.answers.q1_1).toBe("What can we hear near traffic?");
});

test("a full browser can export old papers and migrate them once space is available", async ({ site, page }) => {
  await seedPublishedPapers(page, site);
  await page.evaluate(() => {
    let filled = 0;
    for (let step = 4 * 1024 * 1024; step >= 1; step = Math.floor(step / 2)) {
      try {
        localStorage.setItem("quota-test", "x".repeat(filled + step));
        filled += step;
      } catch (e) {
        if (!(e instanceof DOMException) || e.name !== "QuotaExceededError") throw e;
      }
    }
  });
  await page.goto(`${site}/questionnaire.html`);
  await expect(page.getByRole("status")).toContainText("download a copy");
  await page.locator("#q1_1").fill("Still exportable");
  const exported = JSON.parse(readFileSync(await download(page), "utf8"));
  expect(exported).toMatchObject({
    paperTitle: "Traffic",
    answers: { q1_1: "Still exportable", q1_2: "Street noise" },
  });
  await page.evaluate(() => localStorage.removeItem("quota-test"));
  await page.reload();
  await expect(page.locator("#q1_2")).toHaveValue("Street noise");
  await page.getByText("Manage papers and venue").click();
  await expect(page.locator("#papers option")).toHaveText(["Traffic", "Birds"]);
  await page.locator("#papers").selectOption({ label: "Birds" });
  await expect(page.locator("#q1_1")).toHaveValue("Bird calls");
});

test("a damaged legacy picker list does not hide the saved papers", async ({ site, page }) => {
  await seedPublishedPapers(page, site);
  await page.evaluate(() => localStorage.setItem("questionnairesList", "{"));
  await page.goto(`${site}/questionnaire.html`);
  await expect(page.locator("#title")).toHaveValue("Traffic");
  await expect(page.locator("#q1_2")).toHaveValue("Street noise");
  await page.getByText("Manage papers and venue").click();
  await expect(page.locator("#papers option")).toHaveText(["Birds", "Traffic"]);
});

test("autosave leaves a title alone while its author is typing", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  const title = page.locator("#title");
  await title.fill("City ");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await title.pressSequentially("birds");
  await expect(title).toHaveValue("City birds");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await title.fill("");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await title.pressSequentially("New title ");
  await expect(title).toHaveValue("New title ");
  await title.press("Tab");
  await expect(title).toHaveValue("New title");
  await page.reload();
  await expect(title).toHaveValue("New title");
});

test("successive saves by the published site update its recovered paper", async ({ site, page, context }) => {
  await seedPublishedPapers(page, site);
  const older = await context.newPage();
  await older.goto(site);
  await page.goto(`${site}/questionnaire.html`);
  await page.getByText("Manage papers and venue").click();
  await writePublishedAnswer(older, "A late answer");
  await page.locator("#papers").selectOption({ label: "Traffic (older tab)" });
  const id = await page.locator("#papers").inputValue();
  await expect(page.locator("#q1_2")).toHaveValue("A late answer");
  await writePublishedAnswer(older, "A second late answer");
  await expect(page.locator("#q1_2")).toHaveValue("A second late answer");
  expect(await page.locator("#papers").inputValue()).toBe(id);
  await expect(page.locator("#papers option")).toHaveCount(3);
  await page.locator("#q1_2").fill("My further edit");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await writePublishedAnswer(older, "A third late answer");
  await expect(page.locator("#q1_2")).toHaveValue("My further edit");
  await page.locator("#papers").selectOption({ label: "Traffic (older tab) 1" });
  await expect(page.locator("#q1_2")).toHaveValue("A third late answer");
});

for (const hasLegacy of [true, false]) {
  test(`pending answers save when storage becomes writable again, legacy=${hasLegacy}`, async ({ site, page }) => {
    if (hasLegacy) await seedPublishedPapers(page, site);
    await page.addInitScript(() => {
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && sessionStorage.getItem("writable") !== "yes") {
          throw new DOMException("Full", "QuotaExceededError");
        }
        put.call(this, key, value);
      };
    });
    await page.goto(`${site}/questionnaire.html`);
    await expect(page.getByRole("status")).toContainText("download a copy");
    await page.locator("#q1_1").fill("Pending answer");
    await expect(page.getByRole("status")).toContainText("download a copy");
    await page.evaluate(() => sessionStorage.setItem("writable", "yes"));
    await page.locator("#q1_3").fill("Now writable");
    await expect(page.getByRole("status")).toHaveText("Saved");
    await page.reload();
    await expect(page.locator("#q1_1")).toHaveValue("Pending answer");
    await expect(page.locator("#q1_3")).toHaveValue("Now writable");
    if (hasLegacy) await expect(page.locator("#q1_2")).toHaveValue("Street noise");
  });
}

test("a deleted paper can be saved as a new paper or left through the picker", async ({ site, page, context }) => {
  await seedPublishedPapers(page, site);
  await page.goto(`${site}/questionnaire.html`);
  const editing = await context.newPage();
  const reading = await context.newPage();
  for (const tab of [editing, reading]) await tab.goto(page.url());
  await holdAutosave(editing);
  await editing.locator("#q1_1").fill("Still writing");
  await page.getByText("Manage papers and venue").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(reading.getByRole("status")).toContainText("deleted");
  await reading.getByText("Manage papers and venue").click();
  await expect(reading.locator("#papers option:checked")).toContainText("deleted");
  await reading.locator("#papers").selectOption({ label: "Birds" });
  await expect(reading.locator("#q1_1")).toHaveValue("Bird calls");
  await editing.getByRole("button", { name: "Save as new paper" }).click();
  await expect(editing.getByRole("button", { name: "Save as new paper" })).toBeHidden();
  await editing.reload();
  await expect(editing.locator("#q1_1")).toHaveValue("Still writing");
  await expect(editing.locator("#q1_2")).toHaveValue("Street noise");
  await editing.getByText("Manage papers and venue").click();
  expect(await editing.locator("#papers").inputValue()).not.toBe("legacy:Traffic");
});

test("retrying a partly saved form does not create a conflict with the same tab", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  await holdAutosave(page);
  await page.evaluate(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.includes(":q1_2/") && !sessionStorage.getItem("retried")) {
        put.call(sessionStorage, "retried", "yes");
        throw new DOMException("Full", "QuotaExceededError");
      }
      put.call(this, key, value);
    };
  });
  await page.locator("#q1_1").fill("First");
  await page.locator("#q1_2").fill("Second");
  await page.clock.fastForward(61000);
  await expect(page.getByRole("status")).toContainText("download a copy");
  await page.locator("#q1_1").fill("First, revised");
  await page.clock.fastForward(61000);
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator("#conflicts")).toBeHidden();
  await expect(page.locator("#q1_1")).toHaveValue("First, revised");
  await expect(page.locator("#q1_2")).toHaveValue("Second");
});

test("a pending edit to a recovered paper survives a second save by the published site", async ({
  site,
  page,
  context,
}) => {
  await seedPublishedPapers(page, site);
  const older = await context.newPage();
  await older.goto(site);
  await page.goto(`${site}/questionnaire.html`);
  await page.getByText("Manage papers and venue").click();
  await writePublishedAnswer(older, "First published edit");
  await page.locator("#papers").selectOption({ label: "Traffic (older tab)" });
  await holdAutosave(page);
  await page.locator("#q1_2").fill("My pending edit to the recovered paper");
  await writePublishedAnswer(older, "Second published edit");
  await expect
    .poll(async () => JSON.parse(readFileSync(await download(page), "utf8")).answers.q1_2)
    .toContain("Second published edit");
  await page.clock.fastForward(61000);
  await page.reload();
  const choices = page.getByRole("group", { name: /Question 1\.2/ });
  await expect(choices).toContainText("Second published edit");
  await expect(choices).toContainText("My pending edit to the recovered paper");
  await choices.getByText("Second published edit", { exact: true }).locator("..").getByRole("button").click();
  await page.reload();
  await expect(choices).toBeHidden();
  await expect(page.locator("#q1_2")).toHaveValue("Second published edit");
});

test("a saved resume link can start a paper in an empty browser", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html?resume`);
  await page.locator("#q1_1").fill("My first answer");
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator("#q1_1")).toHaveValue("My first answer");
});
