import { answerTimers } from "@discontent/timers/server/answer";
import { isFromHere } from "@discontent/todo-collection/controller/fromHere";
import { auth, usersFolder } from "../../../auth";
import { visitorPlace } from "../../../todo/place";
import { homeTimers } from "../../../todo/timers";

async function answer(request: Request) {
  if (!(await visitorPlace())) {
    return Response.json({ error: "Sign in." }, { status: 401 });
  }
  if (!isFromHere(request)) {
    return Response.json({ error: "Not from here." }, { status: 403 });
  }
  const session = usersFolder() ? await auth() : null;
  return answerTimers(
    request,
    homeTimers(),
    session
      ? { user: session.user.id, session: session.session.id }
      : undefined,
  );
}

export { answer as DELETE, answer as POST, answer as PUT };
