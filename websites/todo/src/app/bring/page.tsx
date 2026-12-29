import { BringScreen } from "@discontent/todo-collection/components/BringScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../../todo/buttons";
import { pagePlace } from "../../todo/place";

export const dynamic = "force-dynamic";

/** Where another app's "Send to my todo app" opens. */
export default async function BringPage() {
  const { contentDirectory } = await pagePlace("/bring");
  const { now } = await readTodoData(contentDirectory);
  return <BringScreen now={now} buttons={buttons} />;
}
