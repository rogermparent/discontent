import Link from "next/link";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { buttonVariants } from "@discontent/component-library/components/ui/button";
import { auth, redirectToLogin } from "@/auth";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { NotFoundError } from "recipe-editor/controller/curation/errors";
import {
  previewFold,
  recentFolds,
  type FoldPreview,
  type PastFold,
} from "recipe-editor/controller/curation/recipeFold";
import {
  readTwins,
  type TwinRow,
} from "recipe-editor/controller/curation/recipeTwins";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { FoldView, FoldedView } from "./FoldView";
import { Said } from "./Said";
import { ApartList, TwinList } from "./TwinList";

export const dynamic = "force-dynamic";

export const metadata = { title: "Recipes you have twice" };

function one(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() || undefined;
}

/**
 * `/duplicates`: the recipes this book has twice. Alone it is the list of
 * pairs worth a look; with `?keep=<slug>&fold=<slug>` it is one pair side by
 * side, with what the fold would do and the button that does it — from the
 * list, or from any two recipes picked in Search's Select. Once folded, the
 * same address offers Undo. Signed in only.
 */
export default async function DuplicatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const keep = one(query.keep);
  const fold = one(query.fold);
  const session = await auth();
  const email = session?.user?.email;
  if (!email) {
    return redirectToLogin(
      keep && fold
        ? `/duplicates?${new URLSearchParams({ keep, fold })}`
        : "/duplicates",
    );
  }
  const ctx = curationContextFor(email, getContentDirectory());
  return (
    <PageMain>
      <PageSection maxWidth="5xl" grow>
        <Said>
          {keep && fold ? (
            <Pair {...await readPair(ctx, keep, fold)} />
          ) : (
            <List {...await readList(ctx)} />
          )}
        </Said>
      </PageSection>
    </PageMain>
  );
}

type Context = ReturnType<typeof curationContextFor>;

async function readList(ctx: Context) {
  const [twins, folds] = await Promise.all([readTwins(ctx), recentFolds(ctx)]);
  return { twins, folds };
}

async function readPair(
  ctx: Context,
  keep: string,
  fold: string,
): Promise<{ preview?: FoldPreview; past?: PastFold }> {
  try {
    return { preview: await previewFold(ctx, keep, fold) };
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    /* Folded already: here a moment ago, or on another machine. */
    const past = (await recentFolds(ctx, 200)).find(
      ({ folded }) => folded.slug === fold,
    );
    return past ? { past } : {};
  }
}

function List({ twins, folds }: Awaited<ReturnType<typeof readList>>) {
  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="m-0 font-display text-3xl font-bold tracking-tight">
          Recipes you have twice
        </h1>
        <p className="mt-2 max-w-prose text-muted-foreground">
          {twins.pairs.length === 0
            ? `None of your ${twins.read} recipes look like copies of each other.`
            : "Look at a pair, pick the one to keep, and fold the other into it. Your plans, links and lists follow."}
        </p>
      </header>
      <TwinList
        title="Almost surely the same"
        pairs={ofSort(twins.pairs, "same")}
      />
      <TwinList title="Worth a look" pairs={ofSort(twins.pairs, "close")} />
      <TwinList
        title="Only the name is alike"
        pairs={ofSort(twins.pairs, "name")}
      />
      {folds.length > 0 && <FoldedView folds={folds} />}
      {twins.apart.length > 0 && <ApartList pairs={twins.apart} />}
    </div>
  );
}

function ofSort(pairs: readonly TwinRow[], sort: TwinRow["sort"]) {
  return pairs.filter((pair) => pair.sort === sort);
}

function Pair({ preview, past }: { preview?: FoldPreview; past?: PastFold }) {
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/duplicates"
        prefetch={false}
        className={buttonVariants({
          variant: "link",
          className: "min-h-11 self-start px-0",
        })}
      >
        All recipes you have twice
      </Link>
      {preview ? (
        <FoldView preview={preview} />
      ) : past ? (
        <FoldedView folds={[past]} heading="h1" />
      ) : (
        <h1 className="m-0 font-display text-2xl font-bold">
          One of these recipes isn’t here any more
        </h1>
      )}
    </div>
  );
}
