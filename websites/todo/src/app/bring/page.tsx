import { BringScreen } from "@discontent/todo-collection/components/BringScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../../todo/buttons";
import { place } from "../../todo/place";

export const dynamic = "force-dynamic";

/** Where another app's "Send to my todo app" opens. */
export default async function BringPage() {
  const { now } = await readTodoData(place().contentDirectory);
  return <BringScreen now={now} buttons={buttons} />;
}
