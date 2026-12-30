/** Show paper activity in the early afternoon. */
export function daytimeZone() {
  const west = (new Date().getUTCHours() - 13 + 24) % 24;
  // The IANA Etc/GMT names count positive offsets west of Greenwich.
  if (west === 0) return "Etc/UTC";
  return west <= 12 ? `Etc/GMT+${west}` : `Etc/GMT-${24 - west}`;
}
