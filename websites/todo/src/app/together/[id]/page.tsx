import { redirect } from "next/navigation";
import { TodoScreen } from "@discontent/todo-collection/components/TodoScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { Keeper } from "../../../components/Keeper";
import { buttons } from "../../../todo/buttons";
import { pagePlace } from "../../../todo/place";

export const dynamic = "force-dynamic";

export default async function TogetherPage({
  params,
}: PageProps<"/together/[id]">) {
  const { id } = await params;
  const { contentDirectory, author } = await pagePlace(`/together/${id}`);
  const data = await readTodoData(contentDirectory);
  /* Deleted, here or on another copy: the front page can bring it back. */
  if (!data.now.together.some((one) => one.id === id)) redirect("/");
  return (
    <>
      <TodoScreen
        data={data}
        owner={author.name}
        show={{ together: id }}
        buttons={buttons}
      />
      <Keeper head={data.copy.head} />
    </>
  );
}
