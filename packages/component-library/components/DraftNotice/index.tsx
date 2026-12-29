import { Button } from "../ui/button";

/** Over a draft on its own page, for the one person who can open it. */
export function DraftNotice({ publish }: { publish: () => Promise<void> }) {
  return (
    <form
      action={publish}
      className="mx-auto my-2 flex w-fit flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2 text-sm print:hidden"
    >
      <p>This is a draft. Only you can see it.</p>
      <Button type="submit" size="sm">
        Publish
      </Button>
    </form>
  );
}
