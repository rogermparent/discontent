import { KeptScreen } from "@discontent/todo-collection/components/KeptScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../../todo/buttons";
import { pagePlace } from "../../todo/place";

export const dynamic = "force-dynamic";

/** What a device keeps, and `public/sw.js` answers with out of reach. */
export default async function KeptPage() {
  const { contentDirectory, author } = await pagePlace("/");
  return (
    <KeptScreen
      data={await readTodoData(contentDirectory)}
      owner={author.name}
      heading="Todo"
      buttons={buttons}
    />
  );
}
