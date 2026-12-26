// The recipe's edit form with the editor out of reach
// (`docs/away-changes.md`): Save keeps the edit on the device, it goes once the
// editor answers, and one the editor has to ask about opens again in the form.
// The real form, bar and `/outbox`; the editor is answered for by the test.

import { IDBFactory } from "fake-indexeddb";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Component, type ReactNode } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { CHANGE_ID_FIELD } from "recipe-website-common/controller/formState";
import type { Recipe } from "recipe-website-common/controller/types";
import type { Edit } from "recipe-website-common/util/awayChanges";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/bean-soup/edit",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

import EditRecipeForm from "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/form";
import { OutboxProvider } from "../websites/recipe-website/editor/src/outbox/OutboxProvider";
import { OutboxView } from "../websites/recipe-website/editor/src/outbox/OutboxView";
import { readOutbox } from "../websites/recipe-website/editor/src/outbox/store";

const actions = vi.hoisted(() => ({ saveRecipe: vi.fn() }));
vi.mock("../websites/recipe-website/editor/controller/actions", () => ({
  saveRecipe: actions.saveRecipe,
}));
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/choicesActions",
  () => ({ choicesStartAction: vi.fn(), choicesResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/gramsActions",
  () => ({
    gramsStartAction: vi.fn(),
    gramsResultAction: vi.fn(),
    saveGramsToBankAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/nutritionActions",
  () => ({
    nutritionPreviewAction: vi.fn(),
    nutritionStartAction: vi.fn(),
    nutritionResultAction: vi.fn(),
    saveNutritionToBankAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/editActions",
  () => ({ editStartAction: vi.fn(), editResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/fillActions",
  () => ({ fillStartAction: vi.fn(), fillResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/groupsActions",
  () => ({ groupsStartAction: vi.fn(), groupsResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/readyActions",
  () => ({ readyStartAction: vi.fn(), readyResultAction: vi.fn() }),
);
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});

/** The editor: whether it answers, and what it says to each change. */
const editor = {
  there: false,
  answer: (_id: string): object => ({ state: "done", said: "" }),
};
const posts: { id: string; change: Edit }[][] = [];

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
  sessionStorage.clear();
  actions.saveRecipe.mockReset();
  editor.there = false;
  posts.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!editor.there) throw new TypeError("Failed to fetch");
    if (url === "/api/version") return Response.json({ build: "b" });
    const { changes } = JSON.parse(init!.body as string);
    posts.push(changes);
    return Response.json({
      results: changes.map(({ id }: { id: string }) => ({
        id,
        ...editor.answer(id),
      })),
    });
  });
});
afterEach(cleanup);

/** What a redirect does to the page: the form is gone. */
class Leaves extends Component<{ children: ReactNode }, { left: boolean }> {
  state = { left: false };
  static getDerivedStateFromError = () => ({ left: true });
  render() {
    return this.state.left ? <p>Left the form</p> : this.props.children;
  }
}
const redirect = () =>
  Promise.reject(
    Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;push;/recipe/bean-soup;303;",
    }),
  );

const SOUP: Recipe = {
  name: "Bean Soup",
  date: 1_760_400_000_000,
  description: "Thick.",
  ingredients: [{ ingredient: "beans" }, { ingredient: "1 tsp salt" }],
  instructions: [{ text: "Simmer." }],
};
const newer: Recipe = { ...SOUP, name: "White Bean Soup" };

const show = (props: object = {}, recipe = SOUP, version = "v1") =>
  render(
    <OutboxProvider owner="me">
      <Leaves>
        <EditRecipeForm
          recipe={recipe}
          slug="bean-soup"
          version={version}
          {...props}
        />
      </Leaves>
    </OutboxProvider>,
  );
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
const nameInput = () =>
  document.querySelector<HTMLInputElement>('input[name="name"]')!;
const rename = (value: string) =>
  fireEvent.change(nameInput(), { target: { value } });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
const kept = () => screen.findByTestId("recipe-form-kept");
const waiting = async () =>
  (await readOutbox()).waiting as { id: string; change: Edit; why?: string }[];
async function goHome(answer = editor.answer) {
  editor.there = true;
  editor.answer = answer;
  await act(async () => void window.dispatchEvent(new Event("online")));
}

/** Save away, and have the editor ask about it. Its id. */
async function clash(): Promise<string> {
  show();
  await settle();
  rename("Smoky Bean Soup");
  save();
  await kept();
  const why = "The name changed at home too. Choose which to keep.";
  await goHome((id) => ({
    state: "refused",
    why,
    open: `/recipe/bean-soup/edit?away=${id}`,
  }));
  await waitFor(async () => expect((await waiting())[0].why).toBe(why));
  return (await waiting())[0].id;
}

describe("Save with the editor out of reach", () => {
  it("keeps the edit with the recipe it was made on, and says when it is saved", async () => {
    show();
    await settle();
    rename("Smoky Bean Soup");
    save();
    expect(await kept()).toHaveTextContent(
      "Kept on this device. It’s saved when you’re home.",
    );
    expect(actions.saveRecipe).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue("Smoky Bean Soup");
    const [{ change }] = await waiting();
    expect(change).toMatchObject({
      kind: "edit",
      recipe: "bean-soup",
      name: "Smoky Bean Soup",
      base: SOUP,
      over: "v1",
    });
    expect(new Map(change.form).get("name")).toBe("Smoky Bean Soup");
    expect(new Map(change.form).get("ingredients[1].ingredient")).toBe(
      "1 tsp salt",
    );
    const names = change.form.map(([name]) => name);
    expect(names).not.toContain(BASE_VERSION_FIELD);
    expect(names).not.toContain(CHANGE_ID_FIELD);

    await goHome(() => ({
      state: "done",
      said: "Your edit to Smoky Bean Soup is saved.",
      href: "/recipe/bean-soup",
    }));
    await waitFor(async () =>
      expect(await kept()).toHaveTextContent(
        "Your edit to Smoky Bean Soup is saved. Open the recipe",
      ),
    );
    expect(posts).toHaveLength(1);
    expect(await waiting()).toEqual([]);
  });

  it("saved again before it went, waits once, with the last words", async () => {
    show();
    await settle();
    rename("Smoky Bean Soup");
    save();
    await kept();
    const [first] = await waiting();
    rename("Smokier Bean Soup");
    save();
    await waitFor(async () =>
      expect((await waiting()).map(({ change }) => change.name)).toEqual([
        "Smokier Bean Soup",
      ]),
    );
    const [second] = await waiting();
    expect(second.id).not.toBe(first.id);
    expect(second.change.over).toBe("v1");
  });

  it("whose answer was lost is kept under the id it was sent with", async () => {
    editor.there = true;
    editor.answer = () => ({ state: "later" });
    actions.saveRecipe.mockImplementation(async () => {
      editor.there = false;
      throw new TypeError("Failed to fetch");
    });
    show();
    await settle();
    rename("Smoky Bean Soup");
    save();
    await kept();
    const form = actions.saveRecipe.mock.calls[0].at(-1) as FormData;
    expect(form.get(CHANGE_ID_FIELD)).toMatch(/^[0-9a-z]{26}$/);
    expect((await waiting()).map(({ id }) => id)).toEqual([
      form.get(CHANGE_ID_FIELD),
    ]);
  });

  it("with a new photo isn't kept, and says so; the words and the photo stay", async () => {
    /* jsdom can't draw one. */
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:soup");
    show();
    await settle();
    rename("Smoky Bean Soup");
    const picture = document.querySelector<HTMLInputElement>(
      'input[type="file"][name="image"]',
    )!;
    fireEvent.change(picture, {
      target: { files: [new File(["x"], "soup.jpg", { type: "image/jpeg" })] },
    });
    save();
    expect(await screen.findByTestId("recipe-form-message")).toHaveTextContent(
      "The editor is out of reach, and a new photo or video can’t wait on this device.",
    );
    expect(await waiting()).toEqual([]);
    expect(nameInput()).toHaveValue("Smoky Bean Soup");
    expect(screen.getByAltText("Image to upload")).toBeInTheDocument();
  });

  it("at home goes to the editor alone, and leaves nothing waiting", async () => {
    editor.there = true;
    actions.saveRecipe.mockImplementation(redirect);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    show();
    await settle();
    rename("Smoky Bean Soup");
    save();
    await screen.findByText("Left the form");
    quiet.mockRestore();
    expect(actions.saveRecipe).toHaveBeenCalledTimes(1);
    expect(await waiting()).toEqual([]);
  });
});

describe("an edit the editor has to ask about", () => {
  it("waits on /outbox with what it changes and a way to open it", async () => {
    const id = await clash();
    expect(await kept()).toHaveTextContent(
      "The name changed at home too. Choose which to keep. Press Save to settle it here.",
    );
    cleanup();
    render(
      <OutboxProvider owner="me">
        <OutboxView />
      </OutboxProvider>,
    );
    const row = await screen.findByTestId("outbox-waiting");
    expect(row).toHaveTextContent("Edit to Smoky Bean Soup");
    expect(within(row).getByTestId("outbox-edit")).toHaveTextContent(
      "−Before: Bean Soup+After: Smoky Bean Soup",
    );
    expect(
      within(row).getByRole("link", { name: "Open the edit" }),
    ).toHaveAttribute("href", `/recipe/bean-soup/edit?away=${id}`);
  });

  it("opens in the form over the newer recipe, is chosen, and goes with Save", async () => {
    const id = await clash();
    cleanup();
    /* The page as the editor has it now. */
    show({ away: id }, newer, "v2");
    const panel = await screen.findByTestId("changed-since-opened");
    expect(nameInput()).toHaveValue("Smoky Bean Soup");
    const both = within(panel).getByRole("button", {
      name: "Keep both changes",
    });
    expect(both).toBeDisabled();
    fireEvent.click(within(panel).getByLabelText("Yours"));
    fireEvent.click(both);
    await settle();
    expect(await waiting()).toHaveLength(1);

    actions.saveRecipe.mockImplementation(redirect);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    save();
    await screen.findByText("Left the form");
    quiet.mockRestore();
    const form = actions.saveRecipe.mock.calls[0].at(-1) as FormData;
    expect(form.get("name")).toBe("Smoky Bean Soup");
    expect(form.get(BASE_VERSION_FIELD)).toBe("v2");
    await waitFor(async () => expect(await waiting()).toEqual([]));
  });

  it("chosen away from home, waits again in place of the first", async () => {
    const id = await clash();
    cleanup();
    show({ away: id }, newer, "v2");
    const panel = await screen.findByTestId("changed-since-opened");
    editor.there = false;
    fireEvent.click(within(panel).getByLabelText("Yours"));
    fireEvent.click(
      within(panel).getByRole("button", { name: "Keep both changes" }),
    );
    await settle();
    save();
    expect(await kept()).toHaveTextContent("Kept on this device.");
    const now = await waiting();
    expect(now).toHaveLength(1);
    expect(now[0].id).not.toBe(id);
    expect(now[0].why).toBeUndefined();
    expect(now[0].change).toMatchObject({ over: "v2", base: newer });
  });
});
