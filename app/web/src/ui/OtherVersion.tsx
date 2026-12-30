import type { ReactNode } from "react";

interface OtherVersionProps {
  what: string;
  children: ReactNode;
  onKeepMine(): void;
  onTakeOther(): void;
}

export function OtherVersion({ what, children, onKeepMine, onTakeOther }: OtherVersionProps) {
  const title = `This ${what} also changed somewhere else`;
  return (
    <div className="suggestion" role="group" aria-label={title}>
      <p className="small muted">{title}. The page still shows yours. The other one is:</p>
      <div className="pre">{children}</div>
      <div className="actions">
        <button className="button primary" onClick={onKeepMine}>
          Keep mine
        </button>
        <button className="button" onClick={onTakeOther}>
          Use the other one
        </button>
      </div>
    </div>
  );
}
