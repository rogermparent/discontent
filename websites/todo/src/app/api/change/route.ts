import { revalidatePath } from "next/cache";
import { createTodoActions } from "@discontent/todo-collection/controller/actions";
import { answerChange } from "@discontent/todo-collection/controller/changeRoute";
import { visitorPlace } from "../../../todo/place";

/** A change that waited on a device until the app was back in reach. */
export async function POST(request: Request) {
  const place = await visitorPlace();
  if (!place) return Response.json({ error: "Sign in." }, { status: 401 });
  return answerChange(request, (at) =>
    createTodoActions({
      place: async () => ({ ...place, author: { ...place.author, at } }),
      revalidate: () => revalidatePath("/", "layout"),
    }),
  );
}
