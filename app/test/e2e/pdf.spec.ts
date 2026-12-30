import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Planner } from "./fixtures.ts";
import { expect, test } from "./fixtures.ts";

const TEX = "\\documentclass{article}\n\\title{Birds}\n\\begin{document}\nText\n\\end{document}\n";
const FAKE = process.env.RPP_LATEX_PATH;

function write(planner: Planner, name: string, data: string | Buffer) {
  const path = join(planner.app.store.dir(planner.id), name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, data);
  planner.app.room.chats.projectChanged(planner.id);
}
async function openLatexPaper(planner: Planner) {
  await planner.openPaper();
  write(planner, "paper/main.tex", TEX);
}
async function openPdfTab(planner: Planner) {
  await planner.page.getByRole("button", { name: "Add a tab" }).click();
  await planner.page.getByRole("menuitem", { name: "PDF" }).click();
}
const pageText = (page: Page, n: number) => page.locator(".textLayer").getByText(`Page ${n} of Birds`);

test("the PDF is built and read in the app", async ({ planner, page }) => {
  const outside: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(planner.url)) outside.push(r.url());
  });
  const alerts: string[] = [];
  page.on("dialog", (d) => {
    alerts.push(d.message());
    void d.dismiss();
  });
  await openLatexPaper(planner);
  await planner.goto("files");
  await expect(page.getByText("Not built yet.")).toBeVisible();
  await expect(page.locator(".pdfcard").getByText(/can read any file on this computer/)).toBeVisible();
  await page.getByRole("button", { name: "Build the PDF" }).click();
  await expect(pageText(page, 1)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("of 3")).toBeVisible();

  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("textbox", { name: "Page", exact: true })).toHaveValue("2");
  await expect(pageText(page, 2)).toBeInViewport();
  for (const wrong of ["1.5", "9", "x"]) {
    await page.getByRole("textbox", { name: "Page", exact: true }).fill(wrong);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Page", exact: true })).toHaveValue("2");
  }
  await page.getByRole("textbox", { name: "Page", exact: true }).fill("3");
  await page.keyboard.press("Enter");
  await expect(pageText(page, 3)).toBeInViewport();
  await expect(page.getByRole("textbox", { name: "Page", exact: true })).toBeFocused();

  const width = () =>
    page
      .locator(".pdfViewer .page")
      .first()
      .evaluate((p) => p.clientWidth);
  const room = () => page.locator(".pdfscroll").evaluate((p) => p.clientWidth);
  const fit = page.getByRole("button", { name: "Fit width" });
  await expect(fit).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs((await width()) - (await room()))).toBeLessThan(50);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(width).toBeGreaterThan(await room());
  await expect(fit).toHaveAttribute("aria-pressed", "false");
  await fit.click();
  await expect.poll(async () => (await width()) <= (await room())).toBe(true);

  const waiting = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download the PDF" }).click();
  expect((await waiting).suggestedFilename()).toBe("paper.pdf");
  expect(outside).toEqual([]);
  expect(alerts).toEqual([]);
});

test("links in a PDF open safely, and links that run code do nothing", async ({ planner, page }) => {
  await openLatexPaper(planner);
  await planner.goto("files");
  await page.getByRole("button", { name: "Build the PDF" }).click();
  const links = page.locator(".annotationLayer a[href]");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", "https://example.org/");
  await expect(links).toHaveAttribute("target", "_blank");
  await expect(links).toHaveAttribute("rel", /noopener noreferrer/);
});

test("a build error opens its line, keeps the old PDF, and goes to the writer as a task", async ({ planner, page }) => {
  await openLatexPaper(planner);
  await planner.app.room.builds.start(planner.id);
  write(planner, "paper/sections/intro.tex", "Fine.\nBad \\badmacro here.\n");
  await openPdfTab(planner);
  await expect(page.getByText("The paper has changed since this PDF was built.")).toBeVisible();
  await page.getByRole("button", { name: "Rebuild" }).click();
  await expect(page.getByText("The PDF was not built.")).toBeVisible();
  await expect(page.getByText("Undefined control sequence: \\badmacro")).toBeVisible();
  await expect(pageText(page, 1)).toBeVisible();

  await page.getByRole("button", { name: "sections/intro.tex:2" }).click();
  await expect(planner.panel.getByRole("tab", { name: "intro.tex" })).toHaveAttribute("aria-selected", "true");
  await expect(planner.panel.locator(".filesource .here")).toContainText("Bad \\badmacro here.");

  await planner.panel.getByRole("tab", { name: "PDF" }).click();
  await page.getByRole("button", { name: "Ask the writer to fix it", exact: true }).click();
  await expect(planner.panel.locator(".chip")).toHaveText(/Build the PDF and fix errors/);
  await expect(planner.panel.getByRole("textbox", { name: "Message Writer" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => planner.claude.turns[0]?.prompt).toContain("build_pdf");
});

test("the paper checks do not call a paper fine when its build failed", async ({ planner, page }) => {
  await openLatexPaper(planner);
  await planner.goto("files");
  await expect(page.getByText("No problems found.")).toBeVisible();
  write(planner, "paper/main.tex", TEX.replace("Text", "\\badmacro"));
  await page.getByRole("button", { name: "Build the PDF" }).click();
  await expect(page.getByText("The PDF was not built.")).toBeVisible();
  await expect(page.getByText("The last build failed. These checks found nothing else.")).toBeVisible();
  await expect(page.getByText("No problems found.")).toBeHidden();
});

test("a PDF opens where the author left it, also after a rebuild", async ({ planner, page }) => {
  await openLatexPaper(planner);
  await planner.app.room.builds.start(planner.id);
  await openPdfTab(planner);
  const box = page.getByRole("textbox", { name: "Page", exact: true });
  await expect(pageText(page, 1)).toBeVisible();
  await box.fill("3");
  await page.keyboard.press("Enter");
  await expect(pageText(page, 3)).toBeInViewport();
  await planner.panel.getByRole("tab", { name: "Questions" }).click();
  await planner.panel.getByRole("tab", { name: "PDF" }).click();
  await expect(box).toHaveValue("3");
  write(planner, "paper/main.tex", TEX.replace("{Birds}", "{Bats}"));
  await page.getByRole("button", { name: "Rebuild" }).click();
  await expect(page.locator(".textLayer").getByText("Page 3 of Bats")).toBeInViewport();
  await expect(box).toHaveValue("3");
  write(planner, "paper/main.tex", `${TEX.replace("{Birds}", "{Owls}")}\\onepage\n`);
  await page.getByRole("button", { name: "Rebuild" }).click();
  await expect(page.locator(".textLayer").getByText("Page 1 of Owls")).toBeVisible();
  await expect(box).toHaveValue("1");
});

/** Holds back the pages that PDF.js asks its worker for, as a busy computer would. */
async function holdPages(page: Page) {
  await page.addInitScript(() => {
    // Each worker numbers its requests from 1.
    const asked = new Map<Worker, Set<number>>();
    // PDF.js listens twice to each worker, so one answer has two listeners.
    const held = new Map<Event, (() => void)[]>();
    const ended = new Set<Worker>();
    const state = { held, ended };
    Object.assign(window, { pdfPages: state });
    const { postMessage, addEventListener, terminate } = Worker.prototype;
    Worker.prototype.postMessage = function (this: Worker, ...message: unknown[]) {
      const [request] = message as [{ action?: string; callbackId: number }];
      if (request.action === "GetPage") asked.set(this, new Set([...(asked.get(this) ?? []), request.callbackId]));
      postMessage.apply(this, message as never);
    };
    Worker.prototype.addEventListener = function (this: Worker, type: string, listener: never, options: never) {
      const run = (listener as (e: Event) => void).bind(this);
      const isHeld = (id: number) => asked.get(this)?.has(id);
      const wrapped = (e: MessageEvent<{ callback?: number; callbackId: number }>) => {
        if (e.data?.callback && isHeld(e.data.callbackId)) held.set(e, [...(held.get(e) ?? []), () => run(e)]);
        else run(e);
      };
      addEventListener.call(this, type, type === "message" ? (wrapped as EventListener) : run, options);
    };
    Worker.prototype.terminate = function () {
      ended.add(this);
      terminate.call(this);
    };
  });
  await page.reload();
  type Held = { pdfPages: { held: Map<Event, (() => void)[]>; ended: Set<Worker> } };
  return {
    count: () => page.evaluate(() => (window as unknown as Held).pdfPages.held.size),
    release: () =>
      page.evaluate(() => {
        const { held } = (window as unknown as Held).pdfPages;
        for (const run of [...held.values()].flat()) run();
        held.clear();
      }),
    workersEnded: () => page.evaluate(() => (window as unknown as Held).pdfPages.ended.size),
  };
}

test("a PDF can be closed or rebuilt while its first page is still loading", async ({ planner, page }) => {
  const complaints: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") complaints.push(m.text());
  });
  await openLatexPaper(planner);
  await planner.app.room.builds.start(planner.id);
  const pages = await holdPages(page);
  await openPdfTab(planner);
  await expect.poll(pages.count).toBe(1);
  await planner.panel.getByRole("tab", { name: "Questions" }).click();
  await pages.release();
  await expect.poll(pages.workersEnded).toBe(1);

  await planner.panel.getByRole("tab", { name: "PDF" }).click();
  await expect.poll(pages.count).toBe(1);
  await page.getByRole("button", { name: "Rebuild" }).click();
  await expect.poll(pages.count).toBe(2);
  await pages.release();
  await expect.poll(pages.workersEnded).toBe(2);
  await expect(pageText(page, 1)).toBeVisible();
  expect(complaints).toEqual([]);
});

test("an edit made in another program shows when the author comes back", async ({ planner, page }) => {
  await openLatexPaper(planner);
  await planner.app.room.builds.start(planner.id);
  await openPdfTab(planner);
  await expect(pageText(page, 1)).toBeVisible();
  writeFileSync(join(planner.app.store.dir(planner.id), "paper/main.tex"), `${TEX}% changed\n`);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await expect(page.getByText("The paper has changed since this PDF was built.")).toBeVisible();
});

test("a build can be stopped", async ({ planner, page }) => {
  await openLatexPaper(planner);
  write(planner, "paper/main.tex", `${TEX}\\slow\n`);
  await planner.goto("files");
  await page.getByRole("button", { name: "Build the PDF" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("The build was stopped.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Build again" })).toBeVisible();
});

test("without LaTeX the app says how to get it, and looks again when asked", async ({ planner, page }) => {
  await openLatexPaper(planner);
  process.env.RPP_LATEX_PATH = "/missing";
  try {
    await planner.goto("files");
    await page.getByRole("button", { name: "Build the PDF" }).click();
    await expect(page.getByRole("heading", { name: "No LaTeX was found on this computer" })).toBeVisible();
    await expect(page.getByText("docker pull texlive/texlive")).toBeVisible();
  } finally {
    process.env.RPP_LATEX_PATH = FAKE;
  }
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.locator(".buildstate").getByText(/can read any file on this computer/)).toBeVisible();
});

test("an image that PDF.js decodes with WebAssembly shows without it", async ({ planner, page }) => {
  const image = Buffer.from(
    "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABAAAwcHAAAAAAAPY29scgEAAAAAABAAAACtanAyY/9P/1EALwAAAAAAEAAAABAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAQEBAAB/1wAEEBASEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAKQAB/5PPtAgET8+0CAifz7QIBcmAgICAgICAgICAgID/2Q==",
    "base64",
  );
  const draw = "q 200 0 0 200 0 0 cm /I Do Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /I 5 0 R >> >> >>",
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 16 /Height 16 /Filter /JPXDecode /Length ${image.length} >>\nstream\n${image.toString("latin1")}\nendstream`,
  ];
  const body = objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join("");
  await planner.openPaper();
  write(planner, "library/scan.pdf", Buffer.from(`%PDF-1.5\n${body}trailer\n<< /Root 1 0 R >>\n%%EOF\n`, "latin1"));
  await planner.goto("files");
  await page.getByRole("button", { name: "scan.pdf" }).click();
  const middle = () =>
    page
      .locator(".pdf canvas")
      .first()
      .evaluate((c: HTMLCanvasElement) => {
        const [red = 0, green = 0, blue = 0] =
          c.getContext("2d")?.getImageData(c.width / 2, c.height / 2, 1, 1).data ?? [];
        return red > 150 && green < 90 && blue < 90;
      });
  await expect.poll(middle).toBe(true);
});

test("a file that is not a PDF says so", async ({ planner, page }) => {
  await planner.openPaper();
  write(planner, "library/broken.pdf", "nothing here");
  await planner.goto("files");
  await page.getByRole("button", { name: "broken.pdf" }).click();
  await expect(page.getByText("This PDF cannot be shown here.")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("the PDF fills the screen and nothing is cut off", async ({ planner, page }) => {
    await openLatexPaper(planner);
    await planner.goto("files");
    await page.getByRole("button", { name: "Build the PDF" }).click();
    await expect(pageText(page, 1)).toBeVisible();
    const box = await page.locator(".guidepanel").boundingBox();
    expect(box?.x).toBe(0);
    expect(box?.width).toBe(390);
    expect(await page.locator(".pdfbar").evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Close the PDF" }).click();
    await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
  });
});
