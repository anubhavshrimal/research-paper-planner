const MAX_TITLE = 48;

export function shorten(text: string) {
  const line =
    text
      .replace(/[*_#`>]/g, "")
      .trim()
      .split("\n")[0] ?? "";
  return line.length > MAX_TITLE ? `${line.slice(0, MAX_TITLE - 2).trimEnd()}…` : line;
}
