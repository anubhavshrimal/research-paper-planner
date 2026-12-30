export function Activity({ asks, busy }: { asks: boolean; busy?: boolean }) {
  if (asks)
    return (
      <span className="ask" title="Needs your permission">
        !
      </span>
    );
  return busy && <span className="pulse" title="Working" />;
}
