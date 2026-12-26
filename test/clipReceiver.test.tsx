/**
 * `/new-recipe/clip` (the "Save recipe" bookmark's receiving page): who it
 * listens to, what it sends on, and where it goes.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClipReceiver } from "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/clip/ClipReceiver";
import {
  CLIP_KIND,
  CLIP_READY,
} from "../websites/recipe-website/editor/src/clip/message";

const mocks = vi.hoisted(() => ({
  action: vi.fn(),
  replace: vi.fn(),
}));
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/clip/actions",
  () => ({ clipPageAction: mocks.action }),
);
const router = { replace: mocks.replace };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const opener = { postMessage: vi.fn() };
const SITE = "https://food.test";
const PAGE = {
  kind: CLIP_KIND,
  url: `${SITE}/tart`,
  html: "<nav>SECRET</nav><p>2 pears</p>",
};
const models = {
  local: { available: false },
  claude: { available: true, model: "claude-test" },
} as never;

function hear(data: unknown, origin = SITE, source: unknown = opener) {
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  return act(async () => {
    window.dispatchEvent(event);
  });
}
const show = () =>
  render(<ClipReceiver aiModels={models} modelDefault="auto" />);

beforeEach(() => {
  mocks.action.mockReset().mockResolvedValue({ job: "01JOB" });
  mocks.replace.mockReset();
  opener.postMessage.mockReset();
  Object.defineProperty(window, "opener", {
    configurable: true,
    value: opener,
  });
});
afterEach(() => {
  Object.defineProperty(window, "opener", { configurable: true, value: null });
});

describe("the receiving page", () => {
  it("asks the tab that opened it, trims the page and opens the form", async () => {
    show();
    expect(opener.postMessage).toHaveBeenCalledWith({ kind: CLIP_READY }, "*");
    await hear(PAGE);
    expect(mocks.action).toHaveBeenCalledTimes(1);
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("url")).toBe(PAGE.url);
    expect(sent.get("html")).toContain("2 pears");
    expect(sent.get("html")).not.toContain("SECRET");
    expect(sent.get("read")).toBeNull();
    expect(mocks.replace).toHaveBeenCalledWith("/new-recipe?job=01JOB");
  });

  it("hears no other window, and no page from another site", async () => {
    show();
    await hear(PAGE, SITE, window);
    await hear(PAGE, SITE, null);
    expect(mocks.action).not.toHaveBeenCalled();
    await hear(PAGE, "https://evil.test");
    expect(mocks.action).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("another site");
  });

  it("takes one page, however many are sent", async () => {
    mocks.action.mockResolvedValue({ message: "No." });
    show();
    await hear(PAGE);
    await hear(PAGE);
    await hear({ ...PAGE, url: `${SITE}/other` });
    expect(mocks.action).toHaveBeenCalledTimes(1);
  });

  it("asks a model only when its button is pressed", async () => {
    mocks.action.mockResolvedValueOnce({ ask: { name: "Tart" } });
    show();
    await hear(PAGE);
    expect(mocks.action).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Read it with/ }));
    });
    expect((mocks.action.mock.calls[1][0] as FormData).get("read")).toBe("ai");
  });

  it("opened by itself, takes a pasted page", async () => {
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: null,
    });
    show();
    const box = await screen.findByLabelText("Paste the copied page");
    await act(async () => {
      fireEvent.paste(box, {
        clipboardData: { getData: () => JSON.stringify(PAGE) },
      });
    });
    expect(mocks.replace).toHaveBeenCalledWith("/new-recipe?job=01JOB");
  });
});
