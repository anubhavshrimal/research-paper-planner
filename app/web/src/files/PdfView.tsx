import type { PDFDocumentLoadingTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
// The viewer reads PDF.js from the page, so it must load after it.
import { EventBus, LinkTarget, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { useEffect, useRef, useState } from "react";
import { IconButton, IconLink } from "../ui/Icon.tsx";
import "./pdf.css";

GlobalWorkerOptions.workerSrc = worker;
const data = (folder: string) => new URL(`/pdfjs/${folder}/`, location.href).href;
const FIT = "page-width";
const SMALLEST = 0.25;
const BIGGEST = 5;

/** Where the author was in each PDF, for when a tab opens again or the PDF is rebuilt. */
const places = new Map<string, string>();

/** The viewer may still wait for the first page, and PDF.js reports an error if the document ends before that. */
async function endShown(task: PDFDocumentLoadingTask | undefined) {
  if (!task) return;
  const pdf = await task.promise;
  await Promise.allSettled([pdf.getPage(1)]);
  await task.destroy();
}

interface PdfViewProps {
  url: string;
  name: string;
  height?: string;
}

export default function PdfView({ url, name, height }: PdfViewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<{ viewer: PDFViewer; links: PDFLinkService }>();
  const [status, setStatus] = useState<"opening" | "ready" | "failed">("opening");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [scale, setScale] = useState(1);
  const [isFit, setFit] = useState(true);

  useEffect(() => {
    const container = scroller.current;
    if (!container) return;
    const eventBus = new EventBus();
    const links = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
    const live = new AbortController();
    // The published types leave out abortSignal.
    const options = {
      container,
      eventBus,
      linkService: links,
      removePageBorders: true,
      abortSignal: live.signal,
    };
    const viewer = new PDFViewer(options);
    links.setViewer(viewer);
    const on = (event: string, run: (detail: never) => void) => eventBus.on(event, run, { signal: live.signal });
    on("pagesinit", () => {
      const place = places.get(name);
      viewer.currentScaleValue = FIT;
      const isShorter = Number(/^page=(\d+)/.exec(place ?? "")?.[1]) > viewer.pagesCount;
      if (isShorter) viewer.currentPageNumber = viewer.pagesCount;
      else if (place) links.setHash(place);
      setPage(viewer.currentPageNumber);
    });
    on("pagechanging", ({ pageNumber }: { pageNumber: number }) => setPage(pageNumber));
    on("scalechanging", (change: { scale: number; presetValue?: string }) => {
      setScale(change.scale);
      setFit(change.presetValue === FIT);
    });
    on("updateviewarea", ({ location }: { location: { pdfOpenParams: string } }) => {
      places.set(name, location.pdfOpenParams.slice(1));
    });
    const observer = new ResizeObserver(() => {
      if (viewer.currentScaleValue === FIT) viewer.currentScaleValue = FIT;
      viewer.update();
    });
    observer.observe(container);
    setParts({ viewer, links });
    return () => {
      live.abort();
      observer.disconnect();
      viewer.setDocument(null as never);
      viewer.cleanup();
    };
  }, [name]);

  const shown = useRef<PDFDocumentLoadingTask>(undefined);
  useEffect(() => {
    if (!parts) return;
    const task = getDocument({
      url,
      cMapUrl: data("cmaps"),
      standardFontDataUrl: data("standard_fonts"),
      wasmUrl: data("wasm"),
      // WebAssembly would need a looser page policy. PDF.js has a slower way for the rare images that use it.
      useWasm: false,
    });
    let isLive = true;
    task.promise.then(
      (pdf) => {
        if (!isLive) return;
        const before = shown.current;
        shown.current = task;
        parts.viewer.setDocument(pdf);
        parts.links.setDocument(pdf);
        setPages(pdf.numPages);
        setStatus("ready");
        void endShown(before);
      },
      () => {
        if (isLive && !shown.current) setStatus("failed");
      },
    );
    return () => {
      isLive = false;
      if (shown.current !== task) void task.destroy();
    };
  }, [parts, url]);
  useEffect(() => () => void endShown(shown.current), []);

  const viewer = parts?.viewer;
  const zoom = (by: number) => {
    if (viewer) viewer.currentScale = Math.min(BIGGEST, Math.max(SMALLEST, viewer.currentScale * by));
  };
  const goTo = (to: number) => {
    if (viewer && Number.isInteger(to) && to >= 1 && to <= pages) viewer.currentPageNumber = to;
  };
  const isReady = status === "ready";
  return (
    <div className="pdf" style={height ? { height } : undefined}>
      <div className="pdfbar" role="toolbar" aria-label="PDF">
        <IconButton name="up" label="Previous page" disabled={!isReady || page <= 1} onClick={() => goTo(page - 1)} />
        <IconButton name="down" label="Next page" disabled={!isReady || page >= pages} onClick={() => goTo(page + 1)} />
        <PageBox page={page} pages={pages} onGo={goTo} />
        <span className="grow" />
        <IconButton name="minus" label="Zoom out" disabled={!isReady} onClick={() => zoom(1 / 1.2)} />
        <span className="pdfscale">{Math.round(scale * 100)}%</span>
        <IconButton name="plus" label="Zoom in" disabled={!isReady} onClick={() => zoom(1.2)} />
        <button
          className="button small"
          aria-pressed={isFit}
          disabled={!isReady}
          onClick={() => {
            if (viewer) viewer.currentScaleValue = FIT;
          }}
        >
          Fit width
        </button>
        <IconLink name="download" label="Download the PDF" href={`${url}&download`} />
      </div>
      <div className="pdfpages">
        {status === "opening" && <p className="fileinfo muted">Opening…</p>}
        {status === "failed" && (
          <p className="fileinfo muted">
            This PDF cannot be shown here. <a href={`${url}&download`}>Download it</a>
          </p>
        )}
        <div className="pdfscroll" ref={scroller} role="region" tabIndex={0} aria-label="Pages">
          <div className="pdfViewer" />
        </div>
      </div>
    </div>
  );
}

function PageBox({ page, pages, onGo }: { page: number; pages: number; onGo(page: number): void }) {
  const [typed, setTyped] = useState<string>();
  const go = () => {
    if (typed && Number(typed) !== page) onGo(Number(typed));
    setTyped(undefined);
  };
  return (
    <form
      className="pdfpage"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <input
        inputMode="numeric"
        aria-label="Page"
        value={typed ?? page}
        disabled={!pages}
        onChange={(e) => setTyped(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={go}
      />{" "}
      of {pages || "…"}
    </form>
  );
}
