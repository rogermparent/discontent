/** The tools as this machine has them: with the one that reads a file. */
import { SlugSchema } from "@discontent/content-tools/fields";
import {
  CHANGE,
  createServer,
  tool,
  type Tool,
} from "@discontent/content-tools/mcp";
import { z } from "zod";
import { readPicture } from "../controller/curation/picture";
import {
  setProjectImage,
  type PortfolioTarget,
} from "../controller/curation/portfolio";
import { expectVersion, PORTFOLIO_SERVER, portfolioTools } from "./registry";

export const localTools = (at: () => PortfolioTarget): Tool[] =>
  portfolioTools(at, [
    tool({
      name: "project_set_image",
      title: "Set a project's picture",
      description:
        "Put a picture from this machine on a project, in place of the one it has: a JPEG, PNG, WebP, AVIF or GIF up to 15 MB. The place and camera details in the file are left out. null takes the picture off.",
      inputSchema: z.strictObject({
        slug: SlugSchema,
        file: z.string().min(1).max(4096).nullable().describe("A path."),
        expectVersion,
      }),
      annotations: CHANGE,
      run: async ({ slug, file, ...options }) =>
        setProjectImage(
          at(),
          slug,
          file === null ? null : await readPicture(file),
          options,
        ),
    }),
  ]);

export const createPortfolioServer = (target: PortfolioTarget) =>
  createServer(
    PORTFOLIO_SERVER,
    localTools(() => target),
  );
