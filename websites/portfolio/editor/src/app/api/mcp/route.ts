import { revalidatePath } from "next/cache";
import { findUserByToken } from "@discontent/auth/users";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getSettingsDirectory } from "@discontent/cms/settings";
import { handleTools } from "@discontent/content-tools/http";
import { portfolioContentTypes } from "../../../../controller/contentTypes";
import { PORTFOLIO_SERVER, portfolioTools } from "../../../../mcp/registry";

/**
 * `POST /api/mcp`: the portfolio's tools for a client on another machine.
 *
 * With no token made (`pnpm token create`), nobody gets past the 401. The
 * session cookie doesn't count here (`http.ts` says why). `POST` only: each
 * request is one whole answer, so there is no stream to open with a `GET`.
 *
 * The tool that reads a picture from a path is left out, since the path would
 * be on this machine and the caller isn't.
 */
export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  const contentDirectory = getContentDirectory();
  return handleTools(request, {
    identify: (token) => findUserByToken(contentDirectory, token),
    info: PORTFOLIO_SERVER,
    tools: ({ email }) =>
      portfolioTools(() => ({
        contentDirectory,
        settingsDirectory: getSettingsDirectory(),
        author: { name: email, email },
      })).map((each) =>
        each.annotations.readOnlyHint
          ? each
          : { ...each, run: (input) => each.run(input).finally(refresh) },
      ),
  });
}

/** The pages this editor already drew. After a refusal too: one can come after
 * the files were written, when the commit is what failed. */
function refresh(): void {
  revalidateDerivedState(portfolioContentTypes);
  revalidatePath("/", "layout");
}
