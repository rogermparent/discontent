// The cookbook shelf's forms. The actions are stood in for; `books.test.ts`
// runs the real ones.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const actions = vi.hoisted(() => ({
  addBookAction: vi.fn(),
  renameBookAction: vi.fn(),
  removeBookAction: vi.fn(),
  addBookLineAction: vi.fn(),
  changeBookLineAction: vi.fn(),
  pasteIndexAction: vi.fn(),
  readIndexPhotosAction: vi.fn(),
  readPhotoAgainAction: vi.fn(),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("recipe-editor/controller/actions/books", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { BookDetailsForm } from "../websites/recipe-website/editor/src/books/BookDetailsForm";
import { BookLines } from "../websites/recipe-website/editor/src/books/BookLines";
import { IndexPhotos } from "../websites/recipe-website/editor/src/books/IndexPhotos";
import { PasteIndex } from "../websites/recipe-website/editor/src/books/PasteIndex";
import type { BookReading } from "recipe-website-common/util/bookReading";

const BOTH = { local: true, claude: "at most about 4 cents a photo" };

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset().mockResolvedValue({ ok: true });
  }
  router.push.mockReset();
  router.refresh.mockReset();
});

afterEach(() => vi.useRealTimers());

const button = (name: string | RegExp) => screen.getByRole("button", { name });

function choose(...names: string[]) {
  fireEvent.change(screen.getByLabelText("Photos of the index"), {
    target: { files: names.map((name) => new File(["x"], name)) },
  });
}

describe("adding a book", () => {
  it("goes to the new book, and keeps the words when it fails", async () => {
    actions.addBookAction.mockResolvedValueOnce({ error: "On your shelf." });
    render(<BookDetailsForm />);
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Made Up" } });
    fireEvent.click(button("Add book"));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "On your shelf.",
    );
    expect(title).toHaveProperty("value", "Made Up");
    actions.addBookAction.mockResolvedValueOnce({ ok: true, id: "abc" });
    fireEvent.click(button("Add book"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/books/abc"));
  });
});

describe("photographing the index", () => {
  it("reads for nothing unless Claude is picked", async () => {
    render(<IndexPhotos book="b" readers={BOTH} readings={[]} />);
    expect(screen.getByRole("radio", { name: /^Free/ })).toHaveProperty(
      "checked",
      true,
    );
    expect(button("Read the photo")).toHaveProperty("disabled", true);
    choose("1.jpg", "2.jpg");
    fireEvent.click(button("Read 2 photos"));
    await waitFor(() =>
      expect(actions.readIndexPhotosAction).toHaveBeenCalledTimes(2),
    );
    for (const [book, form] of actions.readIndexPhotosAction.mock.calls) {
      expect(book).toBe("b");
      expect((form as FormData).get("model")).toBe("local");
      expect((form as FormData).getAll("photos")).toHaveLength(1);
    }
    await waitFor(() =>
      expect(button("Read the photo")).toHaveProperty("disabled", true),
    );
  });

  it("keeps the photos that were not sent, and says which one stopped", async () => {
    actions.readIndexPhotosAction
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ error: "Can't be read." });
    render(<IndexPhotos book="b" readers={BOTH} readings={[]} />);
    choose("1.jpg", "2.heic", "3.jpg");
    fireEvent.click(button("Read 3 photos"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "2.heic: Can't be read.",
    );
    expect(button("Read 2 photos")).toHaveProperty("disabled", false);
  });

  it("never picks the paid reader by itself", () => {
    render(
      <IndexPhotos
        book="b"
        readers={{ local: false, claude: "2 cents" }}
        readings={[]}
      />,
    );
    choose("1.jpg");
    expect(button("Read the photo")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("radio", { name: /^Claude/ }));
    expect(button("Read the photo")).toHaveProperty("disabled", false);
  });

  const READ: BookReading = {
    job: "j1",
    photo: "one.jpg",
    model: "local",
    state: "read",
    found: 80,
    added: 76,
    check: 3,
  };

  it("says how each photo went, and offers it again", async () => {
    render(
      <IndexPhotos
        book="b"
        readers={BOTH}
        readings={[
          READ,
          {
            job: "j2",
            photo: "two.jpg",
            model: "local",
            state: "failed",
            why: "The GPU is busy.",
          },
        ]}
      />,
    );
    const rows = within(screen.getByTestId("index-readings"));
    expect(rows.getByText("80 lines read, 76 new, 3 to check")).toBeTruthy();
    expect(rows.getByText("The GPU is busy.")).toBeTruthy();
    fireEvent.click(button("Try again: two.jpg"));
    await waitFor(() =>
      expect(actions.readPhotoAgainAction).toHaveBeenCalledWith("j2", "local"),
    );
    fireEvent.click(button("Read with Claude (paid): one.jpg"));
    await waitFor(() =>
      expect(actions.readPhotoAgainAction).toHaveBeenCalledWith("j1", "claude"),
    );
  });

  it("looks again only while something is being read", () => {
    vi.useFakeTimers();
    const live: BookReading = {
      job: "j3",
      photo: "three.jpg",
      model: "local",
      state: "waiting",
    };
    const { rerender } = render(
      <IndexPhotos book="b" readers={BOTH} readings={[live]} />,
    );
    act(() => void vi.advanceTimersByTime(11_000));
    expect(router.refresh).toHaveBeenCalledTimes(2);
    rerender(<IndexPhotos book="b" readers={BOTH} readings={[READ]} />);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});

describe("pasting the index", () => {
  it("clears once it is read, and says what came of it", async () => {
    actions.pasteIndexAction.mockResolvedValue({
      ok: true,
      said: "2 lines added",
    });
    render(<PasteIndex book="b" />);
    const text = screen.getByLabelText("Index text");
    fireEvent.change(text, { target: { value: "Rice, 12\nRolls, 14" } });
    fireEvent.click(button("Add these lines"));
    expect(await screen.findByText("2 lines added")).toBeTruthy();
    expect(text).toHaveProperty("value", "");
  });
});

describe("a book's lines", () => {
  const book = {
    id: "b",
    title: "Made Up",
    lines: [
      { text: "Rice", pages: "12" },
      { text: "black, soup", under: "Beans", pages: "112" },
      { text: "Roast d[?]ck", pages: "77", check: true as const },
      ...Array.from({ length: 150 }, (_, n) => ({
        text: `Dish number ${n}`,
        pages: String(200 + n),
      })),
    ],
  };

  it("shows the doubtful ones first, and finds any of them", () => {
    render(<BookLines book={book} />);
    const rows = () => screen.getAllByTestId("book-line");
    expect(rows()[0].textContent).toContain("Roast d[?]ck");
    expect(rows()[0].textContent).toContain("check");
    expect(rows()).toHaveLength(100);
    fireEvent.click(button("Show all 153 lines"));
    expect(rows()).toHaveLength(153);
    fireEvent.change(screen.getByLabelText("Find a line in this book"), {
      target: { value: "bean soup" },
    });
    expect(rows().map((row) => row.textContent)).toEqual([
      "black, soup under Beanspage 112Fix",
    ]);
  });

  it("fixes a line, and takes one out", async () => {
    render(<BookLines book={book} />);
    fireEvent.click(button("Fix Roast d[?]ck, page 77"));
    fireEvent.change(screen.getByLabelText("Dish"), {
      target: { value: "Roast duck" },
    });
    fireEvent.click(button("Save"));
    await waitFor(() =>
      expect(actions.changeBookLineAction).toHaveBeenCalledWith(
        "b",
        "|roast d[?]ck|77",
        { text: "Roast duck", under: "", pages: "77" },
      ),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Fix Rice, page 12" }),
    );
    fireEvent.click(button("Remove"));
    await waitFor(() =>
      expect(actions.changeBookLineAction).toHaveBeenLastCalledWith(
        "b",
        "|rice|12",
        null,
      ),
    );
  });
});
