import Link from "next/link";
import type { ReactNode } from "react";
import type { HistoryPageData } from "@discontent/cms/git/historyActions";
import type {
  HistoryItemRow,
  HistoryRow,
  SiteVersion,
} from "@discontent/cms/git/siteHistory";
import { Button } from "@discontent/component-library/components/ui/button";
import { ActionButton } from "./ActionButton";
import { BackupPanel, type BackupActions } from "./BackupPanel";
import { ChangeList } from "./ChangeList";
import type { PutBackOutcome } from "./PutBackPanel";
import { SavedAt } from "./SavedAt";
import { SitePutBack } from "./SitePutBack";

/** The site's server actions (`createHistoryActions`). */
export interface SiteHistoryActions extends BackupActions {
  start(): Promise<PutBackOutcome>;
  keepOutside(): Promise<PutBackOutcome>;
  putBack(input: unknown): Promise<PutBackOutcome>;
}

const ACT: Record<HistoryItemRow["act"], string> = {
  added: "added",
  changed: "changed",
  deleted: "deleted",
  renamed: "changed",
};

function Row({ row }: { row: HistoryRow }) {
  if ("added" in row) {
    return (
      <Entry title={`${row.added} things added`}>
        <p className="text-sm">
          <SavedAt at={row.at} />
        </p>
      </Entry>
    );
  }
  const { kind, kindLabel, slug, name, act, changes, commit, at, by } = row;
  /* An address never goes back, so a plain rename has nothing to. */
  const back =
    act === "deleted" || changes.some(({ key }) => key !== "address");
  const item = encodeURIComponent(`${kind}/${slug}`);
  return (
    <Entry
      title={name}
      action={
        back ? (
          <Button asChild size="sm" variant="outline" className="min-h-10">
            <Link
              href={`/history?version=${commit}&item=${item}`}
              prefetch={false}
            >
              {act === "deleted" ? "Bring it back" : "Put back"}
              <span className="sr-only">
                : {name}, <SavedAt at={at} />
              </span>
            </Link>
          </Button>
        ) : undefined
      }
    >
      <p className="text-sm [overflow-wrap:anywhere]">
        {kindLabel} {ACT[act]} <SavedAt at={at} />
        {by ? ` by ${by}` : ""}
      </p>
      {changes.length > 0 ? <ChangeList changes={changes} /> : null}
    </Entry>
  );
}

function Entry({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3"
      data-testid="history-row"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere]">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </li>
  );
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h1 className="text-2xl font-bold">{children}</h1>
);

function VersionView({
  version,
  putBack,
}: {
  version: SiteVersion;
  putBack: SiteHistoryActions["putBack"];
}) {
  const { at, name, gone, base } = version;
  return (
    <>
      <p className="text-sm">
        <Link href="/history" className="underline">
          All history
        </Link>
      </p>
      <Heading>{name}</Heading>
      <p>
        {gone ? (
          <>
            As it was before it was deleted <SavedAt at={at} />.
          </>
        ) : (
          <>
            As it was before the save of <SavedAt at={at} />. Below is what
            would change if you put it back.
          </>
        )}
      </p>
      <SitePutBack key={base ?? "gone"} version={version} putBack={putBack} />
    </>
  );
}

/** `/history` for a small site: its saves, putting back, and the backup. */
export function SiteHistoryPage({
  data,
  actions,
  things,
}: {
  data: HistoryPageData;
  actions: SiteHistoryActions;
  /** "projects, pages, menus and site details". */
  things: string;
}) {
  if (data.view === "version") {
    return (
      <div className="flex flex-col gap-4">
        <VersionView version={data.version} putBack={actions.putBack} />
      </div>
    );
  }
  const { state, history, item, done } = data;
  if (!state.kept) {
    return (
      <div className="flex flex-col gap-4">
        <Heading>History</Heading>
        <p>
          Nothing is kept yet: a save replaces what was there, and a delete is
          final. Keep history, and every save of your {things} can be looked at
          and put back.
        </p>
        <ActionButton
          action={actions.start}
          pendingLabel="Starting…"
          className="min-h-11"
        >
          Keep history
        </ActionButton>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Heading>{item ? "Earlier versions" : "History"}</Heading>
      {done ? (
        <p
          role="status"
          className="rounded-md border border-border bg-card px-4 py-3 text-sm"
        >
          Put back. The version from before is still in the list below.
        </p>
      ) : null}
      {item ? (
        <p className="text-sm">
          <Link href="/history" className="underline">
            All history
          </Link>
        </p>
      ) : (
        <>
          <BackupPanel
            backup={state.backup}
            setBackup={actions.setBackup}
            backUp={actions.backUp}
            stopBackup={actions.stopBackup}
          />
          {state.outside > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
              <p>
                {state.outside === 1
                  ? "1 file was changed outside this editor and isn't in the history yet."
                  : `${state.outside} files were changed outside this editor and aren't in the history yet.`}
              </p>
              <ActionButton
                action={actions.keepOutside}
                pendingLabel="Adding…"
                variant="outline"
                className="min-h-10"
              >
                Add to the history
              </ActionButton>
            </div>
          ) : null}
        </>
      )}
      {history.rows.length === 0 ? (
        <p>
          {item
            ? "No earlier versions are kept for this one."
            : "No saves yet."}
        </p>
      ) : (
        <section aria-labelledby="saves-heading">
          <h2 id="saves-heading" className="mb-2 text-lg font-semibold">
            Saves
          </h2>
          <ol className="flex flex-col gap-3">
            {history.rows.map((row) => (
              <Row
                key={
                  "added" in row
                    ? row.commit
                    : `${row.commit}/${row.kind}/${row.slug}`
                }
                row={row}
              />
            ))}
          </ol>
        </section>
      )}
      {history.more ? (
        <Button asChild variant="outline" className="min-h-10 self-start">
          <Link
            href={`/history?show=all${item ? `&item=${encodeURIComponent(`${item.kind}/${item.slug}`)}` : ""}`}
          >
            Show older saves
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
