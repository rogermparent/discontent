import { answerSync } from "@discontent/todo-collection/controller/syncRoute";
import { place } from "../../../todo/place";

export function POST(request: Request) {
  return answerSync(request, place());
}
