/**
 * What a form answered, read out as it comes. Empty at first: a live region
 * has to be on the page before its words are.
 */
export function Said({ message, ok }: { message?: string; ok?: boolean }) {
  return (
    <p
      role={ok ? "status" : "alert"}
      className={`text-sm font-medium ${ok ? "" : "text-destructive"}`}
    >
      {message}
    </p>
  );
}
