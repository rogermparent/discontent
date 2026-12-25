import { notFound } from "next/navigation";
import { readContentFile } from "@discontent/cms/content/readContentFile";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { postConfig } from "@/lib/posts";
import { PostDate } from "@/app/PostDate";

export const dynamic = "force-dynamic";

export default async function PostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await readContentFile({
    config: postConfig,
    slug,
    contentDirectory: getContentDirectory(),
  }).catch(() => null);
  if (!post) notFound();
  return (
    <article>
      <PostDate date={post.date} />
      <h1 className="font-display text-4xl font-semibold">{post.title}</h1>
      <StyledMarkdown
        forceWrapper
        forceBlock
        className="post mt-4 text-xl leading-relaxed"
      >
        {post.body}
      </StyledMarkdown>
    </article>
  );
}
