import { answerSync } from "@discontent/todo-collection/controller/syncRoute";
import { visitorPlace } from "../../../todo/place";

export async function POST(request: Request) {
  const place = await visitorPlace();
  if (!place) return Response.json({ error: "Sign in." }, { status: 401 });
  return answerSync(request, place);
}
