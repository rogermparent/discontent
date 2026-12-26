import Link from "next/link";
import { buttonVariants } from "@discontent/component-library/components/ui/button";
import { RecipeImage } from "recipe-website-common/components/RecipeImage";
import type {
  TwinRow,
  TwinSide,
} from "recipe-editor/controller/curation/recipeTwins";
import { ApartButton } from "./Buttons";

/** The one offered to keep: the one more used, then the one with a photo. */
function keepFirst(a: TwinSide, b: TwinSide): [TwinSide, TwinSide] {
  const weight = ({ plans, made, image }: TwinSide) =>
    2 * (plans + made) + (image ? 1 : 0);
  return weight(b) > weight(a) ? [b, a] : [a, b];
}

function times(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function TwinList({
  title,
  pairs,
}: {
  title: string;
  pairs: readonly TwinRow[];
}) {
  if (pairs.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 font-display text-xl font-semibold">{title}</h2>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {pairs.map(({ a, b, reasons }) => {
          const [keep, fold] = keepFirst(a, b);
          return (
            <li
              key={`${a.slug} ${b.slug}`}
              data-testid="twin-pair"
              className="flex flex-col gap-3 rounded-xl border bg-card p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Side side={keep} />
                <Side side={fold} />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="mr-auto text-sm text-muted-foreground">
                  {reasons.join(" · ")}
                </p>
                <ApartButton
                  slugs={[keep.slug, fold.slug]}
                  names={[keep.name, fold.name]}
                  apart
                />
                <Link
                  href={`/duplicates?${new URLSearchParams({ keep: keep.slug, fold: fold.slug })}`}
                  prefetch={false}
                  className={buttonVariants({ className: "min-h-11" })}
                  aria-label={`Look at both: ${keep.name} and ${fold.name}`}
                >
                  Look at both
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Side({ side }: { side: TwinSide }) {
  const facts = [
    ...(side.from ? [side.from] : []),
    ...(side.plans > 0 ? [`in ${times(side.plans, "plan", "plans")}`] : []),
    ...(side.made > 0 ? [`made ${times(side.made, "time", "times")}`] : []),
  ];
  return (
    <div className="flex min-w-0 items-center gap-3">
      <TwinPhoto slug={side.slug} image={side.image} />
      <div className="min-w-0">
        <Link
          href={`/recipe/${side.slug}`}
          prefetch={false}
          className="font-display text-lg leading-snug font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline"
        >
          {side.name}
        </Link>
        {facts.length > 0 && (
          <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
        )}
      </div>
    </div>
  );
}

const PHOTO = "size-16 shrink-0 rounded-md bg-muted object-cover";

export async function TwinPhoto({
  slug,
  image,
}: {
  slug: string;
  image?: string;
}) {
  const empty = <span aria-hidden="true" className={PHOTO} />;
  return image ? (
    <RecipeImage
      slug={slug}
      image={image}
      alt=""
      width={160}
      height={160}
      className={PHOTO}
      fallback={empty}
    />
  ) : (
    empty
  );
}

/** The pairs a person said are two recipes, folded away, each to be asked again. */
export function ApartList({
  pairs,
}: {
  pairs: readonly { a: TwinSide; b: TwinSide }[];
}) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2 font-medium">
        {times(pairs.length, "pair", "pairs")} you said{" "}
        {pairs.length === 1 ? "isn’t" : "aren’t"} the same
      </summary>
      <ul className="m-0 flex list-none flex-col p-0">
        {pairs.map(({ a, b }) => (
          <li
            key={`${a.slug} ${b.slug}`}
            className="flex flex-wrap items-center justify-between gap-2 border-b py-2"
          >
            <span>
              {a.name} and {b.name}
            </span>
            <ApartButton
              slugs={[a.slug, b.slug]}
              names={[a.name, b.name]}
              apart={false}
            />
          </li>
        ))}
      </ul>
    </details>
  );
}
