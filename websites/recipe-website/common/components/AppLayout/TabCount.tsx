/**
 * How many are left, on a tab of the phone's bottom bar: a bubble on the
 * icon, and the words for a screen reader after the tab's name. Nothing at
 * zero. The tab is `relative`.
 */
export function TabCount({ count, what }: { count: number; what: string }) {
  if (count <= 0) return null;
  return (
    <>
      <span
        aria-hidden="true"
        data-testid="tab-count"
        className="absolute top-1.5 left-[55%] min-w-4.5 rounded-full bg-primary px-1 text-center font-mono text-xs leading-4.5 font-semibold text-primary-foreground tabular-nums"
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only">
        , {count} {what}
      </span>
    </>
  );
}
