import { useState } from "react";
import { Markdown } from "../ui/Markdown.tsx";

const MAX_LENGTH = 420;
const MAX_LINES = 7;

export function Folded({ text }: { text: string }) {
  const [isOpen, setOpen] = useState(false);
  const isLong = text.length > MAX_LENGTH || text.split("\n").length > MAX_LINES;
  return (
    <>
      <div className={isLong && !isOpen ? "folded" : ""}>
        <Markdown text={text} />
      </div>
      {isLong && (
        <button className="link small" onClick={() => setOpen(!isOpen)}>
          {isOpen ? "Show less" : "Show full message"}
        </button>
      )}
    </>
  );
}
