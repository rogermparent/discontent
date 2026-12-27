import { redirect } from "next/navigation";
import { TodoScreen } from "@discontent/todo-collection/components/TodoScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { Keeper } from "../../../components/Keeper";
import { buttons } from "../../../todo/buttons";
import { pagePlace } from "../../../todo/place";

export const dynamic = "force-dynamic";

export default async function ListPage({ params }: PageProps<"/list/[id]">) {
  const { id } = await params;
  const { contentDirectory, author } = await pagePlace(`/list/${id}`);
  const data = await readTodoData(contentDirectory);
  /* Deleted, here or on another copy: the front page can bring it back. */
  if (!data.now.lists.some((one) => one.id === id)) redirect("/");
  return (
    <>
      <TodoScreen
        data={data}
        owner={author.name}
        show={{ list: id }}
        buttons={buttons}
      />
      <Keeper head={data.copy.head} />
    </>
  );
}
