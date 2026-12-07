import Link from "next/link";
import type { LinkState } from "recipe-editor/controller/curation/linkBatchStore";

/** 62m: the batch's held link the form was opened from. */
export interface FromBatch {
  id: string;
  n: number;
  url: string;
  /** Why the batch held it ("read by qwen3.5:9b — check its reading…"). */
  reason?: string;
  /** A taken slug's offer (54a): a free one to save it at. */
  offer?: string;
  /**
   * Review 4: the row no longer needs you (imported, skipped… since this
   * link was opened) — the form is not filled, and the save names no batch.
   */
  settled?: { state: LinkState; slug?: string };
}

/** What became of a settled link, after "Link 2 of your batch …". */
function settledWords(state: LinkState): string {
  switch (state) {
    case "imported":
      return "imported";
    case "existing":
      return "already here";
    case "skipped":
      return "skipped";
    case "failed":
      return "failed — retry it from the batch";
    default:
      return "being read again";
  }
}

/**
 * Above the form: which batch this link came from, why it waited, and the
 * way back — where, once it is saved, its row reads Imported. A link
 * settled since says so instead, with the recipe it became.
 */
export function FromBatchNote({ from }: { from: FromBatch }) {
  const back = (
    <Link href={`/import/batch/${from.id}`} className="underline">
      Back to the batch
    </Link>
  );
  if (from.settled) {
    const { state, slug } = from.settled;
    return (
      <div
        role="status"
        className="flex flex-col gap-1 rounded-r-md border-l-2 border-border bg-muted px-3 py-2.5 text-sm"
        data-testid="from-batch"
        data-settled={state}
      >
        <p>
          <b className="font-semibold">
            Link {from.n} of your batch is {settledWords(state)}
          </b>{" "}
          — nothing to save here.
          {slug && (state === "imported" || state === "existing") ? (
            <>
              {" "}
              <Link href={`/recipe/${slug}`} className="underline">
                Open {slug}
              </Link>
              .
            </>
          ) : null}
        </p>
        <p className="text-muted-foreground">{back}</p>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="flex flex-col gap-1 rounded-r-md border-l-2 border-warning bg-muted px-3 py-2.5 text-sm"
      data-testid="from-batch"
    >
      <p>
        <b className="font-semibold">From your batch of links</b> (link {from.n}
        ){from.reason ? <>: {from.reason}.</> : "."}
        {from.offer ? (
          <>
            {" "}
            A free slug:{" "}
            <span className="font-mono text-foreground">{from.offer}</span>.
          </>
        ) : null}
      </p>
      <p className="text-muted-foreground">
        Adjust it and save; the batch then shows it as imported. {back}
      </p>
    </div>
  );
}

/**
 * The save's hidden fields (review 5): the batch and link this form was
 * opened from, so Create settles that row on the server.
 */
export function FromBatchFields({ from }: { from?: FromBatch }) {
  if (!from || from.settled) return null;
  return (
    <>
      <input type="hidden" name="fromBatch" value={from.id} />
      <input type="hidden" name="fromBatchLink" value={String(from.n)} />
    </>
  );
}
