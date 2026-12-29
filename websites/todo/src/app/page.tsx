import { HomeScreen } from "@discontent/todo-collection/components/HomeScreen";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { usersFolder } from "../auth";
import { Keeper } from "../components/Keeper";
import { SignOut } from "../components/SignOut";
import { buttons } from "../todo/buttons";
import { pagePlace } from "../todo/place";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { contentDirectory, author } = await pagePlace("/");
  const data = await readTodoData(contentDirectory);
  return (
    <HomeScreen
      data={data}
      owner={author.name}
      heading="Todo"
      buttons={buttons}
    >
      <Keeper head={data.copy.head} />
      {usersFolder() && <SignOut />}
    </HomeScreen>
  );
}
