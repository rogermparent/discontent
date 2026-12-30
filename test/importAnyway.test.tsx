import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

/*
 * "Import it anyway" on the curator's own screen (Roger, 2026-12-30): the
 * card shows the name it would be saved under before it is pressed, sends
 * one decision for a double tap, and says how it went. The server's half is
 * `curatorImportAnyway.test.ts`.
 */

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: unknown;
  }) => (
    <a href={href} {...props}>
      {children as never}
    </a>
  ),
}));

const { ImportAnyway } =
  await import("../websites/recipe-website/editor/src/curator/ImportAnyway");
type Row =
  import("../websites/recipe-website/editor/controller/agent/review").CuratorReviewClose;

const URL_ = "https://seriouseats.example/scampi";

const row = (
  { clash = true, taken = true }: { clash?: boolean; taken?: boolean } = {},
  call: Partial<Row["call"]> = {},
  extra: Partial<Row> = {},
): Row =>
  ({
    url: URL_,
    call: { id: "close:1", state: "pending", ...call },
    offer: {
      site: "Serious Eats",
      clash,
      named: {
        name: "Shrimp Scampi (Serious Eats)",
        slug: "shrimp-scampi-serious-eats",
      },
      plain: {
        name: "Shrimp Scampi",
        slug: taken ? "shrimp-scampi-seriouseats" : "shrimp-scampi",
        ...(taken
          ? { taken: { slug: "shrimp-scampi", name: "Shrimp Scampi" } }
          : {}),
      },
    },
    ...extra,
  }) as Row;

function card(
  anyway: Row | undefined,
  onDecide = vi.fn(async () => undefined as string | undefined),
) {
  const view = render(
    <ImportAnyway
      name="Shrimp Scampi"
      url={URL_}
      {...(anyway ? { anyway } : {})}
      onDecide={onDecide}
    />,
  );
  return { ...view, onDecide };
}

const button = () =>
  screen.getByRole("button", { name: /^Import it anyway: Shrimp Scampi$/ });
const box = () => screen.getByRole("checkbox", { name: /Add the site's name/ });

it("starts with the site's name where the two clash, and sends one import for two taps", async () => {
  let answer: (value: undefined) => void = () => {};
  const { onDecide } = card(
    row(),
    vi.fn(() => new Promise<undefined>((resolve) => (answer = resolve))),
  );
  expect(box()).toBeChecked();
  expect(screen.getByText("Shrimp Scampi (Serious Eats)")).toBeVisible();
  act(() => {
    const press = button();
    press.click();
    press.click();
  });
  expect(onDecide).toHaveBeenCalledTimes(1);
  expect(onDecide).toHaveBeenCalledWith({
    call: "close:1",
    apply: true,
    queue: true,
    siteName: true,
    slug: "shrimp-scampi-serious-eats",
  });
  await act(async () => answer(undefined));
});

it("unticked, says where it goes instead", async () => {
  const { onDecide } = card(row());
  fireEvent.click(box());
  expect(screen.getByTestId("import-anyway-address")).toHaveTextContent(
    "Yours stays as it is. This one is saved at its own address, “shrimp-scampi-seriouseats”.",
  );
  await act(async () => button().click());
  expect(onDecide).toHaveBeenCalledWith(
    expect.objectContaining({
      siteName: false,
      slug: "shrimp-scampi-seriouseats",
    }),
  );
});

it("starts without it where nothing clashes", () => {
  card(row({ clash: false, taken: false }));
  expect(box()).not.toBeChecked();
  expect(screen.queryByTestId("import-anyway-address")).toBeNull();
});

it("waits for the review, and says a refusal beside the button", async () => {
  const { rerender } = card(undefined);
  expect(button()).toBeDisabled();
  rerender(
    <ImportAnyway
      name="Shrimp Scampi"
      url={URL_}
      anyway={row()}
      onDecide={async () => "Another recipe took it."}
    />,
  );
  await act(async () => button().click());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Another recipe took it.",
  );
  expect(button()).toBeEnabled();
});

it("says how it stands once pressed, and offers the form only after a failure", async () => {
  const { rerender, onDecide } = card(
    row({}, { state: "queued" }, { savedName: "Shrimp Scampi (Serious Eats)" }),
  );
  const show = (anyway: Row) =>
    rerender(
      <ImportAnyway
        name="Shrimp Scampi"
        url={URL_}
        anyway={anyway}
        onDecide={onDecide}
      />,
    );
  const state = () => screen.getByTestId("import-anyway-state");
  expect(state()).toHaveTextContent(
    "Queued. It goes on if you leave this page. To be saved as “Shrimp Scampi (Serious Eats)”.",
  );
  expect(screen.queryByRole("button")).toBeNull();
  show(
    row(
      {},
      { state: "applied", appliedSlug: "shrimp-scampi-serious-eats" },
      { savedName: "Shrimp Scampi (Serious Eats)" },
    ),
  );
  expect(state()).toHaveTextContent(
    "Imported as “Shrimp Scampi (Serious Eats)”.",
  );
  expect(screen.getByRole("link", { name: /^Open it/ })).toHaveAttribute(
    "href",
    "/recipe/shrimp-scampi-serious-eats",
  );
  show(row({}, { state: "failed", error: "The page answered 404." }));
  expect(state()).toHaveTextContent("Failed: The page answered 404.");
  expect(
    screen.getByRole("link", { name: /^Open it in the form/ }),
  ).toHaveAttribute("href", `/new-recipe?import=${encodeURIComponent(URL_)}`);
  await act(async () =>
    screen.getByRole("button", { name: /^Try again/ }).click(),
  );
  expect(onDecide).toHaveBeenCalledWith(
    expect.objectContaining({ retry: true, siteName: false }),
  );
  show(row({}, {}, { existing: { slug: "scampi", name: "Scampi" } }));
  expect(state()).toHaveTextContent("Already yours: Scampi.");
});
