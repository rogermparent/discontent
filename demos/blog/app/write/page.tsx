import { redirect } from "next/navigation";
import { createContent } from "@discontent/cms/content/createContent";
import parseFormData from "@discontent/cms/forms/parseFormData";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { LexicalMarkdownInput } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { postConfig, postForm } from "@/lib/posts";

async function publish(formData: FormData) {
  "use server";
  const { data } = parseFormData(formData, postForm);
  if (!data) redirect("/write");
  const slug = proposeSlug(data.title);
  await createContent({
    config: postConfig,
    slug,
    data: { ...data, date: Date.now() },
    contentDirectory: getContentDirectory(),
    commitMessage: `Add post: ${data.title}`,
  });
  redirect(`/posts/${slug}`);
}

export default function WritePage() {
  return (
    <form action={publish} className="flex flex-col gap-4">
      <h1 className="font-display text-3xl font-semibold">Write a post</h1>
      <TextInput name="title" label="Title" />
      <LexicalMarkdownInput name="body" label="Post" />
      <div>
        <SubmitButton size="lg">Publish</SubmitButton>
      </div>
    </form>
  );
}
