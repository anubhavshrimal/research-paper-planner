import { cpSync } from "node:fs";
import { basename } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// PDF.js loads these when a PDF needs them. Its WebAssembly stays out, because the page policy does not allow it.
const PDF_FILES = ["cmaps", "standard_fonts", "wasm"];
const isNeeded = (path: string) => !/\.wasm$|^quickjs/.test(basename(path));

export default defineConfig({
  root: "web",
  plugins: [
    react(),
    {
      name: "pdf-files",
      closeBundle() {
        for (const folder of PDF_FILES)
          cpSync(`node_modules/pdfjs-dist/${folder}`, `dist/pdfjs/${folder}`, { recursive: true, filter: isNeeded });
      },
    },
  ],
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
