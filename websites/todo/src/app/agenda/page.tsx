import { AgendaScreen } from "@discontent/todo-collection/components/AgendaScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { Keeper } from "../../components/Keeper";
import { buttons } from "../../todo/buttons";
import { pagePlace } from "../../todo/place";

export const dynamic = "force-dynamic";

export default async function AgendaPage() {
  const { contentDirectory, author } = await pagePlace("/agenda");
  const data = await readTodoData(contentDirectory);
  return (
    <>
      <AgendaScreen data={data} owner={author.name} buttons={buttons} />
      <Keeper head={data.copy.head} />
    </>
  );
}
