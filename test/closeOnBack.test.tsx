import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from "@discontent/component-library/components/ui/alert-dialog";
import {
  DialogContent,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "@discontent/component-library/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@discontent/component-library/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@discontent/component-library/components/ui/sheet";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";

/*
 * A phone's Back closes what is open before it leaves the page. jsdom has no
 * `CloseWatcher`; this one keeps the browser's rule: the newest is asked, once.
 */
const watchers: FakeCloseWatcher[] = [];
class FakeCloseWatcher {
  onclose: (() => void) | null = null;
  constructor() {
    watchers.push(this);
  }
  destroy() {
    const at = watchers.indexOf(this);
    if (at >= 0) watchers.splice(at, 1);
  }
}
/** True when something took it; otherwise the browser would leave the page. */
function back(): boolean {
  const watcher = watchers.at(-1);
  if (!watcher) return false;
  act(() => {
    watcher.destroy();
    watcher.onclose?.();
  });
  return true;
}

beforeEach(() => {
  vi.stubGlobal("CloseWatcher", FakeCloseWatcher);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  watchers.length = 0;
});

describe("Back on a phone", () => {
  it("closes a dialog that keeps its own state, then leaves", () => {
    render(
      <DialogRoot>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Paste a list</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    expect(back()).toBe(false);
    fireEvent.click(screen.getByText("Open"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(back()).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(back()).toBe(false);
  });

  it("tells whoever holds a sheet's or a question's state", () => {
    function Held() {
      const [sheet, setSheet] = useState(true);
      const [question, setQuestion] = useState(true);
      return (
        <>
          <Sheet open={sheet} onOpenChange={setSheet}>
            <SheetContent aria-describedby={undefined}>
              <SheetTitle>Tabs</SheetTitle>
            </SheetContent>
          </Sheet>
          <AlertDialog open={question} onOpenChange={setQuestion}>
            <AlertDialogContent aria-describedby={undefined}>
              <AlertDialogTitle>Delete it?</AlertDialogTitle>
            </AlertDialogContent>
          </AlertDialog>
        </>
      );
    }
    render(<Held />);
    expect(back()).toBe(true);
    expect(screen.queryByText("Delete it?")).toBeNull();
    expect(screen.queryByText("Tabs")).not.toBeNull();
    expect(back()).toBe(true);
    expect(screen.queryByText("Tabs")).toBeNull();
    expect(back()).toBe(false);
  });

  it("closes a menu over a dialog first; suggestions are not asked", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Add to list</DialogTitle>
          <Popover>
            <PopoverTrigger>More</PopoverTrigger>
            <PopoverContent>Move up</PopoverContent>
          </Popover>
          <Popover defaultOpen closeOnBack={false}>
            <PopoverTrigger>Search</PopoverTrigger>
            <PopoverContent>Pumpkin</PopoverContent>
          </Popover>
        </DialogContent>
      </DialogRoot>,
    );
    fireEvent.click(screen.getByText("More"));
    expect(screen.queryByText("Move up")).not.toBeNull();
    back();
    expect(screen.queryByText("Move up")).toBeNull();
    expect(screen.queryByText("Add to list")).not.toBeNull();
    back();
    expect(screen.queryByText("Add to list")).toBeNull();
    expect(back()).toBe(false);
  });

  it("asks again when what was asked stays open", () => {
    const asked = vi.fn();
    function Busy() {
      useCloseOnBack(true, asked);
      return null;
    }
    render(<Busy />);
    back();
    back();
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("does nothing where the browser has no CloseWatcher", () => {
    vi.stubGlobal("CloseWatcher", undefined);
    render(
      <DialogRoot defaultOpen>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Still here</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
