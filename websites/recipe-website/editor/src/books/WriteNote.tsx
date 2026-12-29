/** What a form's save said, or why it failed. */
export function WriteNote({ error, said }: { error?: string; said?: string }) {
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      {said}
    </p>
  );
}
