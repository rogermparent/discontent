/**
 * Who can read an index photo here: the free local model, Claude, or
 * neither, as the book's page offers them.
 */
import { aiModels } from "../llm/aiModels";
import { claudeCostEstimate } from "../llm/cost";
import { visionConfig } from "../llm/vision";

export interface IndexReaders {
  /** A local model that reads pictures is set up: free. */
  local: boolean;
  /** Claude is set up: what it costs, in words; undefined when it is not. */
  claude?: string;
}

/**
 * What a full index page comes to on Claude: the photo at its size cap
 * (`CLAUDE_PHOTO_LIMITS`) with the prompt, and three columns of entries
 * out. An estimate, on the high side.
 */
const PAGE_TOKENS = { inputTokens: 2_000, outputTokens: 3_500 };

function priceWords(model: string): string {
  const usd = claudeCostEstimate(model, {
    ...PAGE_TOKENS,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearchRequests: 0,
  });
  if (usd === undefined) return "charged to your Claude API key";
  const cents = Math.ceil(usd * 100);
  return cents <= 1
    ? "a cent or less a photo"
    : `at most about ${cents} cents a photo`;
}

export function indexReaders(): IndexReaders {
  const models = aiModels();
  const vision = visionConfig();
  return {
    local: models.local.available && !!vision && vision.api !== "anthropic",
    ...(models.claude.available && models.claude.model
      ? { claude: priceWords(models.claude.model) }
      : {}),
  };
}

/** Why `model` can't read a photo here, or undefined when it can. */
export function readerProblem(model: "local" | "claude"): string | undefined {
  if (indexReaders()[model]) return undefined;
  return model === "claude"
    ? "Claude isn't set up in this editor."
    : "This editor has no model of its own that reads photos.";
}
