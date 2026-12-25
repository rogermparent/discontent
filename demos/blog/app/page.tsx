import Link from "next/link";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { postConfig } from "@/lib/posts";
import { PostDate } from "./PostDate";

export const dynamic = "force-dynamic";

export default async function FrontPage() {
  const { entries } = await readContentIndex({
    config: postConfig,
    contentDirectory: getContentDirectory(),
    reverse: true,
  });
  return (
    <ul className="divide-y divide-border">
      {entries.map(({ key: [, slug], value }) => (
        <li key={slug} className="py-6 first:pt-0">
          <PostDate date={value.date} />
          <h2 className="font-display text-2xl font-semibold">
            <Link href={`/posts/${slug}`} className="hover:text-primary">
              {value.title}
            </Link>
          </h2>
          <p className="mt-1 text-lg text-muted-foreground">{value.opening}</p>
        </li>
      ))}
    </ul>
  );
}
