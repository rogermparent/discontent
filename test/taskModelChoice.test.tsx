import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { editValuesOfRecipe } from "recipe-website-common/util/editRequest";

/*
 * 61b: the per-run model controls that moved onto the shared registry —
 * Edit with AI's "Ask with" (Auto / Local / Claude, from Settings' "AI
 * model for other tasks", in place of "Use Claude") and Tidy's model
 * (the same three, with a "Local model" select where Tidy offers more than
 * one) — and `AiModelChoice`'s `disabled` while a run is going. The edit
 * box's server actions stand in (never a model, never a server).
 */
const { editStartAction } = vi.hoisted(() => ({
  editStartAction: vi.fn(async () => ({ message: "stand-in: not started" })),
}));
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/editActions",
  () => ({ editStartAction, editResultAction: vi.fn() }),
);

const { AiModelChoice } =
  await import("../websites/recipe-website/editor/src/ai/AiModelChoice");
const { TidyModelChoice, tidyChoiceWords } =
  await import("../websites/recipe-website/editor/src/ai/TidyModelChoice");
const { default: EditWithAi } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/EditWithAi");
type PublicAiModels =
  import("../websites/recipe-website/editor/controller/llm/aiModels").PublicAiModels;

const BOTH: PublicAiModels = {
  claudeOnly: false,
  local: {
    id: "local",
    label: "Local (qwen3:8b)",
    model: "qwen3:8b",
    available: true,
  },
  claude: {
    id: "claude",
    label: "Claude (claude-sonnet-5)",
    model: "claude-sonnet-5",
    available: true,
  },
};

const LOCAL_ONLY: PublicAiModels = {
  ...BOTH,
  claude: {
    id: "claude",
    label: "Claude",
    available: false,
    why: "no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY in editor/.env)",
  },
};

function editBox(models: Parameters<typeof EditWithAi>[0]["models"]) {
  return render(
    <EditWithAi
      slug="pancakes"
      models={models}
      readValues={() => editValuesOfRecipe({ name: "Pancakes" })}
      onEdit={() => ({ applied: [], skipped: [] })}
      onUses={() => ({ applied: [], skipped: [] })}
      onAccept={() => {}}
      onUndo={() => ({ undone: [], kept: [] })}
    />,
  );
}

describe("AiModelChoice, disabled", () => {
  it("every radio is off and a click changes nothing", () => {
    const onChange = vi.fn();
    render(
      <AiModelChoice
        models={BOTH}
        value="auto"
        onChange={onChange}
        legend="Model"
        disabled
      />,
    );
    const group = screen.getByRole("group", { name: "Model" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect(radio).toBeDisabled();
    }
    fireEvent.click(within(group).getByRole("radio", { name: /Claude/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Edit with AI's “Ask with” (61b)", () => {
  it("starts from Settings' default, and sends the choice with the request", async () => {
    editStartAction.mockClear();
    editBox({
      local: "local model qwen3:8b",
      claude: "the Claude API (claude-sonnet-5)",
      registry: BOTH,
      initial: "local",
    });
    const group = screen.getByRole("group", { name: "Ask with" });
    expect(within(group).getByRole("radio", { name: /Local/ })).toBeChecked();
    /* "Use Claude" is gone: the three choices are the control now. */
    expect(screen.queryByLabelText(/Use Claude/)).toBeNull();
    fireEvent.click(within(group).getByRole("radio", { name: /Claude/ }));
    fireEvent.change(screen.getByLabelText("What should change?"), {
      target: { value: "Rename it to Hotcakes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(editStartAction).toHaveBeenCalledTimes(1));
    expect(editStartAction).toHaveBeenCalledWith(
      "pancakes",
      expect.objectContaining({
        task: "request",
        request: "Rename it to Hotcakes",
        model: "claude",
      }),
    );
  });

  it("an untouched “Ask with” is no pick: no model is sent, Settings decides (65d review)", async () => {
    editStartAction.mockClear();
    editBox({
      local: "local model qwen3:8b",
      claude: "the Claude API (claude-sonnet-5)",
      registry: BOTH,
      initial: "local",
    });
    const group = screen.getByRole("group", { name: "Ask with" });
    expect(within(group).getByRole("radio", { name: /Local/ })).toBeChecked();
    expect(group).toHaveTextContent(
      "Auto: the model you picked last, Local or Claude — Claude until you pick one.",
    );
    fireEvent.change(screen.getByLabelText("What should change?"), {
      target: { value: "Rename it to Hotcakes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(editStartAction).toHaveBeenCalledTimes(1));
    expect(editStartAction).toHaveBeenCalledWith(
      "pancakes",
      expect.not.objectContaining({ model: expect.anything() }),
    );
  });

  it("with one model here there is nothing to pick: no control, Settings decides", async () => {
    editStartAction.mockClear();
    editBox({
      local: "local model qwen3:8b",
      registry: LOCAL_ONLY,
      initial: "auto",
    });
    expect(screen.queryByRole("group", { name: "Ask with" })).toBeNull();
    fireEvent.change(screen.getByLabelText("What should change?"), {
      target: { value: "Shorter steps" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(editStartAction).toHaveBeenCalledTimes(1));
    expect(editStartAction).toHaveBeenCalledWith(
      "pancakes",
      expect.not.objectContaining({ model: expect.anything() }),
    );
  });
});

describe("Tidy's model (61b)", () => {
  it("Auto / Local / Claude on the registry; Local's select names one of Tidy's models", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <TidyModelChoice
        registry={BOTH}
        locals={["qwen3.5:9b", "qwen3:8b"]}
        value="auto"
        onChange={onChange}
        disabled={false}
      />,
    );
    const group = screen.getByRole("group", { name: "Model" });
    expect(within(group).getByRole("radio", { name: /Auto/ })).toBeChecked();
    expect(screen.queryByLabelText("Local model")).toBeNull();
    fireEvent.click(within(group).getByRole("radio", { name: /Local/ }));
    expect(onChange).toHaveBeenLastCalledWith("local");

    /* A named model (50b's ids) is Local, with the select on it. */
    rerender(
      <TidyModelChoice
        registry={BOTH}
        locals={["qwen3.5:9b", "qwen3:8b"]}
        value="qwen3:8b"
        onChange={onChange}
        disabled={false}
      />,
    );
    expect(within(group).getByRole("radio", { name: /Local/ })).toBeChecked();
    const select = screen.getByLabelText("Local model");
    expect(select).toHaveValue("qwen3:8b");
    fireEvent.change(select, { target: { value: "qwen3.5:9b" } });
    expect(onChange).toHaveBeenLastCalledWith("qwen3.5:9b");
  });

  it("one local model: no select; while a run goes, all of it is off", () => {
    render(
      <TidyModelChoice
        registry={LOCAL_ONLY}
        locals={["qwen3:8b"]}
        value="local"
        onChange={() => {}}
        disabled
      />,
    );
    expect(screen.queryByLabelText("Local model")).toBeNull();
    const group = screen.getByRole("group", { name: "Model" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect(radio).toBeDisabled();
    }
    expect(
      screen.getByTestId("shopping-tidy-model-choice-why-claude"),
    ).toHaveTextContent("Claude is off: no Claude API key");
  });

  it("says who a run goes to, for “Tidying with …”", () => {
    expect(tidyChoiceWords("auto", BOTH)).toBe("qwen3:8b");
    expect(tidyChoiceWords("claude", BOTH)).toBe("claude-sonnet-5");
    expect(tidyChoiceWords("qwen3.5:9b", BOTH)).toBe("qwen3.5:9b");
  });
});
