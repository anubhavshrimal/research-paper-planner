import type { RefObject } from "react";
import { useEffect, useRef } from "react";

export function useOutsideClick(box: RefObject<HTMLElement | null>, onOutside: (target: HTMLElement) => void) {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    const onDown = ({ target }: Event) => {
      if (!box.current?.contains(target as Node)) latest.current(target as HTMLElement);
    };
    addEventListener("pointerdown", onDown, true);
    return () => removeEventListener("pointerdown", onDown, true);
  }, [box]);
}
