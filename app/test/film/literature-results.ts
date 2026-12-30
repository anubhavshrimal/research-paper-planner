// From app/: node test/film/literature-results.ts [09-literature|10-results]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { useTool } from "../helpers.ts";
import { middle, runFeature } from "./feature.ts";

async function pointBeside(subject: Locator) {
  const box = await subject.boundingBox();
  if (!box) throw Error("The item to record is outside the app.");
  return { x: box.x + box.width - 8, y: box.y + box.height - 3 };
}

async function chat(page: Page, name: string) {
  const room = page.locator(".talk");
  const panel = page.getByRole("button", { name: "Close the side panel", exact: true });
  if (await panel.isVisible()) await panel.click();
  await room.getByRole("tab", { name, exact: true }).click();
  return {
    room,
    box: room.getByRole("textbox", { name: `Message ${name}`, exact: true }),
    send: room.getByRole("button", { name: "Send", exact: true }),
  };
}

const choose = process.argv[2];
if (choose && !["09-literature", "10-results"].includes(choose)) throw Error("Choose 09-literature or 10-results.");

if (!choose || choose === "09-literature")
  await runFeature({
    id: "09-literature",
    camera: { viewport: { width: 1036, height: 800 }, crop: { width: 788, height: 450 } },
    title: "Attention before the Transformer",
    track:
      "WEBVTT\n\n00:00:00.000 --> 00:00:02.600\nThe literature explorer searches arXiv for attention in recurrent translation.\n\n00:00:02.600 --> 00:00:05.450\nOpen the notes on Bahdanau, Cho, and Bengio.\n\n00:00:05.450 --> 00:00:09.650\nThe citation expert checks what their paper supports.\n",
    async record({ page, store, paperId, agent, shot }) {
      const source = "https://arxiv.org/abs/1409.0473";
      const title = "Neural Machine Translation by Jointly Learning to Align and Translate";
      const path = "notes/attention.md";
      const question = "Find the paper on attention in recurrent translation.";
      const check = "Does this source support the wording in our notes?";
      const note = `# Attention in recurrent translation\n\nBahdanau, Cho, and Bengio let each decoder step weight the source positions it needs.\n\n[Read the paper on arXiv](${source})\n`;
      let record = "";
      agent.script = async (turn) => {
        if (turn.context.role.kind === "explorer") {
          record = await useTool(turn, "search_papers", {
            query: "Bahdanau align translate",
            sources: ["arxiv"],
            limit: 1,
          });
          if (!record.includes(source) || !record.includes(title) || !record.includes("fixed-length vector"))
            throw Error("The arXiv search did not return the expected paper and abstract.");
          store.write(paperId, path, note);
          return `**One arXiv match**\n\n[${title}](${source})\n\nBahdanau, Cho, and Bengio · 2014\n\n[Open the research notes](${path})`;
        }
        if (turn.context.role.kind !== "citations") throw Error("The citation must go to the citation expert.");
        const reference = readFileSync(store.filePath(paperId, "paper/references.bib"), "utf8");
        expect(reference).toContain(title);
        expect(reference).toContain(source);
        expect(record).toContain("parts of a source sentence");
        expect(readFileSync(store.filePath(paperId, path), "utf8")).toBe(note);
        return `**Citation checked**\n\n[arXiv:1409.0473](${source}) supports attention over source positions in a recurrent model. Keep the word “recurrent.”`;
      };
      const explorer = await chat(page, "Literature explorer");
      // Frame the chat and notes together.
      const roomBounds = await page.locator(".room").boundingBox();
      if (!roomBounds) throw Error("The literature room is outside the app.");
      expect(roomBounds.width).toBe(788);
      const focus = async (target: Locator) => {
        const point = await middle(target);
        return { x: roomBounds.x + roomBounds.width / 2, y: point.y };
      };
      await explorer.box.fill(question);
      await shot.frame(1.15, explorer.send, { focus: await focus(explorer.box), click: true });
      await explorer.send.click();
      const result = explorer.room.locator(".bubble").filter({ hasText: "One arXiv match" });
      const notes = result.getByRole("link", { name: "Open the research notes" });
      await notes.waitFor({ timeout: 30000 });
      const paper = result.getByRole("link", { name: title, exact: true });
      await expect(paper).toBeVisible();
      await result.scrollIntoViewIfNeeded();
      await shot.frame(1.45, notes, {
        focus: { x: roomBounds.x + roomBounds.width / 2, y: 225 },
        click: true,
        poster: true,
      });
      await notes.click();
      const article = page.locator(".panel .filetext");
      await expect(article).toContainText("each decoder step");
      await shot.frame(2.15, await pointBeside(article.getByRole("link")), {
        focus: await focus(article),
      });
      const citation = await chat(page, "Citation expert");
      await citation.box.fill(check);
      await shot.frame(1.0, citation.send, { focus: await focus(citation.box), click: true });
      await citation.send.click();
      const checked = citation.room.locator(".bubble").filter({ hasText: "Citation checked" });
      await checked.waitFor();
      await checked.scrollIntoViewIfNeeded();
      await shot.frame(3.1, await pointBeside(checked.locator("[data-from]")), { focus: await focus(checked) });
      shot.loop(0.8);
    },
  });

if (!choose || choose === "10-results")
  await runFeature({
    id: "10-results",
    camera: { viewport: { width: 1120, height: 800 }, crop: { width: 788, height: 450 } },
    crispTable: true,
    title: "English-to-German results",
    track:
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.300\nAsk the writer for a table and a plot of the published English-to-German results.\n\n00:00:01.300 --> 00:00:04.100\nFour rows from Table 2 compare BLEU scores and estimated training operations.\n\n00:00:04.100 --> 00:00:09.200\nThe plot shows the same four models against training cost on a logarithmic scale.\n",
    async record({ page, store, paperId, agent, shot }) {
      const { room, box, send } = await chat(page, "Writer");
      const sourceCSV = "library/results.csv";
      const tableFile = "paper/tables/translation-results.csv";
      const figure = "paper/figures/english-german-results.png";
      const request = "Make a table and a plot from the four English–German rows in results.csv.";
      agent.script = async (turn) => {
        if (turn.context.role.kind !== "writer") throw Error("The results request must go to the writer.");
        const csv = readFileSync(store.filePath(paperId, sourceCSV), "utf8");
        const rows = csv
          .trim()
          .split("\n")
          .slice(1)
          .map((row) => row.split(","));
        expect(rows).toEqual([
          ["ConvS2S", "25.16", "9.6e18"],
          ["ConvS2S ensemble", "26.36", "7.7e19"],
          ["Transformer base", "27.3", "3.3e18"],
          ["Transformer big", "28.4", "2.3e19"],
        ]);
        const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹";
        const table = rows.map(([model, bleu, cost]) => {
          const [coefficient, power] = cost!.split("e");
          const exp = [...power!].map((d) => superscripts[Number(d)]).join("");
          return [model, bleu, `${coefficient} × 10${exp}`].join(",");
        });
        store.write(paperId, tableFile, `Model,BLEU,Est. training FLOPs\n${table.join("\n")}\n`);
        await useTool(turn, "show", { title: "English-to-German · Table 2", path: tableFile, height: 250 });
        execFileSync(
          "python3",
          [
            join(import.meta.dirname, "results-plot.py"),
            store.filePath(paperId, sourceCSV),
            store.writePath(paperId, figure),
            "750",
          ],
          {
            env: { ...process.env, MPLCONFIGDIR: join(store.home, ".matplotlib") },
          },
        );
        await useTool(turn, "show", { title: "BLEU and estimated training cost", path: figure, height: 340 });
        return "";
      };
      await box.fill(request);
      await shot.frame(1.3, send, { focus: box, click: true });
      await send.click();
      const table = room.locator(".shown").filter({ hasText: "English-to-German · Table 2" });
      const plot = room.locator(".shown").filter({ hasText: "BLEU and estimated training cost" });
      await plot.locator("img").waitFor();
      await table.scrollIntoViewIfNeeded();
      await expect(table.getByRole("cell", { name: "28.4", exact: true })).toBeVisible();
      const last = table.getByRole("cell", { name: "2.3 × 10¹⁹", exact: true });
      await shot.frame(2.8, await pointBeside(last), { focus: table });
      const image = plot.locator("img");
      await image.evaluate(async (el) => {
        if (el instanceof HTMLImageElement) await el.decode();
      });
      await image.scrollIntoViewIfNeeded();
      const rect = await image.boundingBox();
      if (!rect) throw Error("The plot was not rendered.");
      const point = { x: rect.x + rect.width * 0.72, y: rect.y + rect.height * 0.75 };
      await shot.frame(4.0, point, { focus: await middle(plot), poster: true });
      shot.loop(1.1);
    },
  });
