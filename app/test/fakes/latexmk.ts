#!/usr/bin/env node
// Stands in for latexmk. The paper says what happens: \badmacro is an error, \slow never ends, \onepage makes it short, and anything else gives a PDF of three pages.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

function pdf(title: string, count: number) {
  const text = (lines: string[]) => {
    const body = `BT /F1 20 Tf 72 700 Td ${lines.map((l) => `(${l.replace(/[()\\]/g, "")}) Tj 0 -40 Td`).join(" ")} ET`;
    return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  };
  const first = 6;
  const pages = Array.from({ length: count }, (_, i) => first + i * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\('ran'\\)) >> >>",
    `<< /Type /Pages /Count ${count} /Kids [${pages.map((n) => `${n} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [72 650 300 680] /Border [0 0 0] /A << /S /URI /URI (https://example.org/) >> >>",
    "<< /Type /Annot /Subtype /Link /Rect [72 600 300 640] /Border [0 0 0] /A << /S /URI /URI (javascript:alert\\(1\\)) >> >>",
    ...pages.flatMap((n, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${n + 1} 0 R /Resources << /Font << /F1 3 0 R >> >>${i ? "" : " /Annots [4 0 R 5 0 R]"} >>`,
      text([`Page ${i + 1} of ${title}`, "A link", "A bad link"]),
    ]),
  ];
  let out = "%PDF-1.4\n";
  const starts = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const table = out.length;
  const rows = starts.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}

const main = process.argv.at(-1) ?? "";
console.log(`arguments ${JSON.stringify(process.argv.slice(2))}`);
console.log(`environment ${Object.keys(process.env).join(" ")}`);
console.log(`folder ${process.cwd()}`);

const tex = readdirSync(".", { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".tex"))
  .sort();
let isBad = false;
for (const file of tex) {
  const lines = readFileSync(join(".", file), "utf8").split("\n");
  for (const [i, line] of lines.entries()) {
    if (line.includes("\\slow")) {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      console.log(`processes ${process.pid} ${child.pid}`);
      writeFileSync("started", "");
      await new Promise(() => setInterval(() => {}, 1000));
    }
    if (!line.includes("\\badmacro")) continue;
    isBad = true;
    console.log(
      `./${file}:${i + 1}: Undefined control sequence.\nl.${i + 1} Some text \\badmacro\n                          here`,
    );
  }
}
if (isBad) process.exit(12);
const text = readFileSync(main, "utf8");
const count = text.includes("\\onepage") ? 1 : 3;
const title = /\\title\{([^}]*)\}/.exec(text)?.[1] ?? "a paper";
const output = basename(main).replace(/tex$/, "pdf");
writeFileSync(output, pdf(title, count), "latin1");
console.log(`Output written on ${output} (${count} pages, 1000 bytes).`);
