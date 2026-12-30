import DOMPurify from "dompurify";
import { marked } from "marked";
import type { SyntheticEvent } from "react";
import { createContext, memo, useContext, useMemo } from "react";
import { fileUrl } from "../api.ts";
import type { FileLink } from "../files/links.ts";
import { findFile } from "../files/links.ts";

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noreferrer noopener");
  }
});
export const PaperFiles = createContext<
  { projectId: string; paths: string[]; open(path: string, line?: number): void } | undefined
>(undefined);

function clean(html: string, projectId = "", paths: string[] = [], from = "") {
  // This body belongs to a document that loads nothing, so a remote image is gone before the page sees it.
  const body = DOMPurify.sanitize(html, {
    RETURN_DOM: true,
    FORBID_TAGS: ["style", "form", "input", "button", "video", "audio", "svg", "math"],
    FORBID_ATTR: ["style", "class", "id", "srcset"],
    ALLOW_DATA_ATTR: false,
  });
  if (!body) return "";
  const mark = (el: Element, f: FileLink) => {
    el.setAttribute("data-file", f.path);
    if (f.line) el.setAttribute("data-line", String(f.line));
    el.setAttribute("title", `Open ${f.path}`);
  };
  for (const a of body.querySelectorAll("a")) {
    const href = a.getAttribute("href") ?? "";
    if (/^(https?:|mailto:)/i.test(href)) continue;
    const f = findFile(href, paths, from);
    a.removeAttribute("href");
    a.removeAttribute("target");
    if (f) {
      mark(a, f);
      a.setAttribute("role", "link");
      a.setAttribute("tabindex", "0");
    }
  }
  for (const c of body.querySelectorAll("code")) {
    const f = c.closest("pre, a") ? undefined : findFile(c.textContent ?? "", paths, from);
    if (f) {
      mark(c, f);
      c.setAttribute("role", "link");
      c.setAttribute("tabindex", "0");
    }
  }
  for (const img of body.querySelectorAll("img")) {
    const f = findFile(img.getAttribute("src") ?? "", paths, from);
    if (f) {
      img.setAttribute("src", fileUrl(projectId, f.path));
      mark(img, f);
    } else img.replaceWith(img.getAttribute("alt") || "(picture)");
  }
  return body.innerHTML;
}

export const Markdown = memo(function Markdown({ text, from = "" }: { text: string; from?: string }) {
  const files = useContext(PaperFiles);
  const html = useMemo(
    () => clean(marked.parse(text, { async: false, gfm: true, breaks: true }), files?.projectId, files?.paths, from),
    [text, files?.projectId, files?.paths, from],
  );
  const open = (e: SyntheticEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-file]");
    if (!el?.dataset.file) return;
    e.preventDefault();
    e.stopPropagation();
    files?.open(el.dataset.file, Number(el.dataset.line) || undefined);
  };
  return (
    <div
      className="md"
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter") open(e);
      }}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: clean() runs DOMPurify
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

export function Html({ html }: { html: string }) {
  const safe = useMemo(() => clean(html), [html]);
  // biome-ignore lint/security/noDangerouslySetInnerHtml: clean() runs DOMPurify
  return <div className="md" dangerouslySetInnerHTML={{ __html: safe }} />;
}
