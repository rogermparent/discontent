/** `pnpm --filter resume-builder mcp`: the resume tools over stdio. */
import { serve } from "@discontent/content-tools/stdio";
import { resumeTarget } from "../cli";
import { createResumeServer } from "./registry";

serve("resumes", () => {
  const target = resumeTarget();
  return {
    banner: target.contentDirectory,
    create: () => createResumeServer(target),
  };
});
