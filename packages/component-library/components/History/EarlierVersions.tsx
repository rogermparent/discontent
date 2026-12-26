import Link from "next/link";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  hasEarlierVersions,
  type HistoryItem,
  type HistoryKind,
} from "@discontent/cms/git/siteHistory";

/** An edit page's link to its thing's saves, when there are any to see. */
export async function EarlierVersions({
  kinds,
  item,
}: {
  kinds: readonly HistoryKind[];
  item: HistoryItem;
}) {
  if (!(await hasEarlierVersions(getContentDirectory(), kinds, item))) {
    return null;
  }
  return (
    <p className="mb-2 text-sm">
      <Link
        href={`/history?item=${encodeURIComponent(`${item.kind}/${item.slug}`)}`}
        className="underline"
      >
        Earlier versions
      </Link>
    </p>
  );
}
