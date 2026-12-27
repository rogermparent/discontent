import { redirect } from "next/navigation";
import { TodoScreen } from "@discontent/todo-collection/components/TodoScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../../../todo/buttons";
import { owner, place } from "../../../todo/place";

export const dynamic = "force-dynamic";

export default async function TogetherPage({
  params,
}: PageProps<"/together/[id]">) {
  const { id } = await params;
  const data = await readTodoData(place().contentDirectory);
  /* Deleted, here or on another copy: the front page can bring it back. */
  if (!data.now.together.some((one) => one.id === id)) redirect("/");
  return (
    <TodoScreen
      data={data}
      owner={owner()}
      show={{ together: id }}
      buttons={buttons}
    />
  );
}
