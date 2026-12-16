import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

/*
 * 61a: the "Read with" control (the import form) and Settings' default —
 * Auto / Local / Claude as native radios under one name, a model this
 * editor has no setup for disabled and saying why, and what Auto does
 * here said under them.
 */
const { AiModelChoice, autoWords, readerName, taskAutoWords, usableChoice } =
  await import("../websites/recipe-website/editor/src/ai/AiModelChoice");
type PublicAiModels =
  import("../websites/recipe-website/editor/controller/llm/aiModels").PublicAiModels;

const LOCAL_ONLY: PublicAiModels = {
  claudeOnly: false,
  local: {
    id: "local",
    label: "Local (qwen3:8b)",
    model: "qwen3:8b",
    available: true,
  },
  claude: {
    id: "claude",
    label: "Claude",
    available: false,
    why: "no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env)",
  },
};

const BOTH: PublicAiModels = {
  ...LOCAL_ONLY,
  claude: {
    id: "claude",
    label: "Claude (claude-sonnet-5)",
    model: "claude-sonnet-5",
    available: true,
  },
};

const PI: PublicAiModels = {
  claudeOnly: true,
  local: {
    id: "local",
    label: "Local",
    available: false,
    why: "this editor reads with the Claude API only (RECIPE_LLM_API=anthropic)",
  },
  claude: BOTH.claude,
};

describe("AiModelChoice", () => {
  it("three radios under one name; Claude off with why; Auto said for this editor", () => {
    const onChange = vi.fn();
    render(
      <form aria-label="import">
        <AiModelChoice
          models={LOCAL_ONLY}
          value="auto"
          onChange={onChange}
          name="model"
          legend="Read with"
          hint="“Re-read with AI” says whether."
        />
      </form>,
    );
    const group = screen.getByRole("group", { name: "Read with" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual([
      "auto",
      "local",
      "claude",
    ]);
    expect(
      radios.every((radio) => radio.getAttribute("name") === "model"),
    ).toBe(true);
    expect(within(group).getByRole("radio", { name: "Auto" })).toBeChecked();
    const claude = within(group).getByRole("radio", { name: /^Claude/ });
    expect(claude).toBeDisabled();
    expect(claude).toHaveAccessibleDescription(
      "Claude is off: no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env).",
    );
    expect(group).toHaveTextContent(
      "Auto: the local model (no Claude key here to send it to when the GPU is busy).",
    );
    expect(group).toHaveTextContent("“Re-read with AI” says whether.");

    fireEvent.click(within(group).getByRole("radio", { name: /^Local/ }));
    expect(onChange).toHaveBeenCalledWith("local");
    /* A disabled one never changes it. */
    fireEvent.click(claude);
    expect(onChange).not.toHaveBeenCalledWith("claude");
  });

  it("a form posts the picked choice as `model`", () => {
    const { container } = render(
      <form>
        <AiModelChoice
          models={BOTH}
          value="claude"
          onChange={() => {}}
          name="model"
          legend="Read with"
        />
      </form>,
    );
    const data = new FormData(container.querySelector("form")!);
    expect(data.get("model")).toBe("claude");
  });

  it("the Pi: Local off with why, Auto is Claude", () => {
    render(
      <AiModelChoice
        models={PI}
        value="auto"
        onChange={() => {}}
        legend="Imports read with"
      />,
    );
    expect(screen.getByRole("radio", { name: /^Local/ })).toBeDisabled();
    expect(
      screen.getByRole("group", { name: "Imports read with" }),
    ).toHaveTextContent("Auto: Claude — this editor has no local model.");
  });
});

describe("a photo import (61a review)", () => {
  it("no local vision model: Local off with why, a Local choice posts as Auto, Auto is Claude", () => {
    const onChange = vi.fn();
    const { container } = render(
      <form>
        <AiModelChoice
          models={BOTH}
          value="local"
          onChange={onChange}
          name="model"
          legend="Read with"
          vision={false}
        />
      </form>,
    );
    const group = screen.getByRole("group", { name: "Read with" });
    const local = within(group).getByRole("radio", { name: /^Local/ });
    expect(local).toBeDisabled();
    expect(local).not.toBeChecked();
    expect(local).toHaveAccessibleDescription(
      "Local is off: no local vision model here to read photos (RECIPE_LLM_VISION_MODEL in editor/.env).",
    );
    expect(within(group).getByRole("radio", { name: "Auto" })).toBeChecked();
    expect(group).toHaveTextContent(
      "Auto: Claude — no local vision model here to read photos.",
    );
    expect(new FormData(container.querySelector("form")!).get("model")).toBe(
      "auto",
    );
    fireEvent.click(local);
    expect(onChange).not.toHaveBeenCalledWith("local");
  });

  it("with a local vision model, Local stays on", () => {
    render(
      <AiModelChoice
        models={BOTH}
        value="local"
        onChange={() => {}}
        legend="Read with"
        vision
      />,
    );
    const local = screen.getByRole("radio", { name: /^Local/ });
    expect(local).toBeEnabled();
    expect(local).toBeChecked();
  });

  it("the helpers read `vision` the same way", () => {
    expect(usableChoice("local", BOTH, false)).toBe("auto");
    expect(usableChoice("local", BOTH, true)).toBe("local");
    expect(usableChoice("local", BOTH)).toBe("local");
    expect(readerName("auto", BOTH, false)).toBe("claude-sonnet-5");
    expect(readerName("auto", BOTH, true)).toBe("qwen3:8b");
  });
});

describe("the helpers", () => {
  it("usableChoice: a choice not set up here is Auto", () => {
    expect(usableChoice("claude", LOCAL_ONLY)).toBe("auto");
    expect(usableChoice("claude", BOTH)).toBe("claude");
    expect(usableChoice(undefined, BOTH)).toBe("auto");
    expect(usableChoice("local", PI)).toBe("auto");
  });

  it("autoWords and readerName say what each choice reads with", () => {
    expect(autoWords(BOTH)).toBe(
      "the local model while the GPU is free, Claude when it's busy",
    );
    expect(readerName("auto", BOTH)).toBe("qwen3:8b");
    expect(readerName("claude", BOTH)).toBe("claude-sonnet-5");
    expect(readerName("auto", PI)).toBe("claude-sonnet-5");
  });

  it("taskAutoWords: the other AI tasks' Auto follows the last pick (65d)", () => {
    expect(taskAutoWords(BOTH)).toBe(
      "the model you picked last, Local or Claude — Claude until you pick one",
    );
    expect(taskAutoWords(BOTH, "local")).toBe(
      "your last pick, the local model — Claude when the GPU is busy",
    );
    expect(taskAutoWords(BOTH, "claude")).toBe(
      "your last pick, Claude — the local model when Claude can't",
    );
    expect(taskAutoWords(PI, "local")).toBe(autoWords(PI));
    expect(taskAutoWords(LOCAL_ONLY, "claude")).toBe(autoWords(LOCAL_ONLY));
  });
});
