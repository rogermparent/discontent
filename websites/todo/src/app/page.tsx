import { HomeScreen } from "@discontent/todo-collection/components/HomeScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../todo/buttons";
import { owner, place } from "../todo/place";

export const dynamic = "force-dynamic";

export default async function Home() {
  return (
    <HomeScreen
      data={await readTodoData(place().contentDirectory)}
      owner={owner()}
      heading="Todo"
      buttons={buttons}
    />
  );
}
