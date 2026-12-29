import { redirect } from "next/navigation";
import { planCameFrom } from "@discontent/todo-collection/components/history";
import { PlanScreen } from "@discontent/todo-collection/components/PlanScreen";
import { planLists } from "@discontent/todo-collection/controller/plan";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { buttons } from "../../../todo/buttons";
import { pagePlace } from "../../../todo/place";

export const dynamic = "force-dynamic";

export default async function PlanPage({ params }: PageProps<"/plan/[id]">) {
  const { id } = await params;
  const { contentDirectory } = await pagePlace(`/plan/${id}`);
  const data = await readTodoData(contentDirectory);
  const plan = data.now.plans.find((one) => one.id === id);
  /* Used or dropped, maybe on another device: back to its list. */
  if (!plan) redirect(`/${planCameFrom(data.timeline, id) ?? ""}`);
  if (planLists(data.now, plan).length === 0) redirect("/");
  return <PlanScreen data={data} id={id} buttons={buttons} />;
}
