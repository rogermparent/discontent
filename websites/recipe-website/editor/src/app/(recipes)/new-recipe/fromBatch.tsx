import Link from "next/link";

/** 62m: the batch's held link the form was opened from. */
export interface FromBatch {
  id: string;
  n: number;
  url: string;
  /** Why the batch held it ("read by qwen3.5:9b — check its reading…"). */
  reason?: string;
  /** A taken slug's offer (54a): a free one to save it at. */
  offer?: string;
}

/**
 * Above the form: which batch this link came from, why it waited, and the
 * way back — where, once it is saved, its row reads Imported.
 */
export function FromBatchNote({ from }: { from: FromBatch }) {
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
        Adjust it and save; the batch then shows it as imported.{" "}
        <Link href={`/import/batch/${from.id}`} className="underline">
          Back to the batch
        </Link>
      </p>
    </div>
  );
}
