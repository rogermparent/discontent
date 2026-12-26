// Photos shared into the app, on the import page: which go into Photo, which
// are offered, and when they leave this device.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SharedPhotosNote,
  useSharedPhotos,
} from "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/SharedPhotos";

const store = vi.hoisted(() => ({
  readSharedPhotos: vi.fn(),
  dropSharedPhotos: vi.fn(async () => {}),
}));
vi.mock("../websites/recipe-website/editor/src/pwa/sharedPhotos", () => ({
  PHOTOS_LOST: "lost",
  ...store,
}));

const SHARE = {
  id: "abc",
  at: new Date(2026, 11, 25, 9).getTime(),
  files: [new File(["x"], "card.jpg", { type: "image/jpeg" })],
};
const take = vi.fn();
const drop = vi.fn();

function Page(props: { id?: string; look?: boolean; canRead?: boolean }) {
  const { look = false, canRead = true, id } = props;
  const shared = useSharedPhotos({ id, look, canRead, take, drop });
  return (
    <>
      <SharedPhotosNote {...shared} />
      <button onClick={shared.imported}>Imported</button>
    </>
  );
}
async function open(props: Parameters<typeof Page>[0]) {
  render(<Page {...props} />);
  await act(async () => {});
}
const note = () => screen.queryByTestId("shared-photos");
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  store.readSharedPhotos.mockResolvedValue(SHARE);
});
afterEach(cleanup);

describe("photos shared into the app", () => {
  it("the share just made goes into Photo, and off this device once imported", async () => {
    await open({ id: "abc" });
    expect(take).toHaveBeenCalledExactlyOnceWith(SHARE.files);
    expect(note()).toHaveTextContent(
      "The photo you shared is in Photo below. Press Import to read it.",
    );
    expect(store.dropSharedPhotos).not.toHaveBeenCalled();
    press("Imported");
    expect(store.dropSharedPhotos).toHaveBeenCalledWith("abc");
    expect(note()).toBeNull();
    expect(drop).not.toHaveBeenCalled();
  });

  it("an earlier one is offered, not taken", async () => {
    await open({ look: true });
    expect(take).not.toHaveBeenCalled();
    expect(note()).toHaveTextContent(
      "A photo you shared on Fri 25 Dec is waiting on this device.",
    );
    /* Another photo was imported meanwhile: this one still waits. */
    press("Imported");
    expect(store.dropSharedPhotos).not.toHaveBeenCalled();
    press("Use it");
    expect(take).toHaveBeenCalledWith(SHARE.files);
    press("Remove it");
    expect(drop).toHaveBeenCalled();
    expect(store.dropSharedPhotos).toHaveBeenCalledWith("abc");
  });

  it("waits where no model reads photos", async () => {
    await open({ id: "abc", canRead: false });
    expect(take).not.toHaveBeenCalled();
    expect(note()).toHaveTextContent("Nothing here can read a photo yet.");
  });

  it("opens Photo and says so when it never came", async () => {
    store.readSharedPhotos.mockResolvedValue(undefined);
    await open({ id: "gone" });
    expect(take).toHaveBeenCalledWith([]);
    expect(note()).toHaveTextContent("didn’t get here");
    cleanup();
    await open({ look: true });
    expect(note()).toBeNull();
  });
});
