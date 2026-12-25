import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The screens for a page that isn't there, one that crashed, and the whole
 * app crashed: both apps draw these (`not-found.tsx`, `error.tsx`,
 * `global-error.tsx`). In a real browser: `not-found.spec.ts` and the
 * export's `not-found.spec.ts`.
 */
const at = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => at.pathname,
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
}));
vi.mock("next/form", () => ({
  default: (props: React.ComponentProps<"form">) => <form {...props} />,
}));
vi.mock("../websites/recipe-website/common/components/AppLayout/fonts", () => ({
  fontVariables: "fonts",
}));

import { missingAt } from "../websites/recipe-website/common/components/WayBack/missing";
import { NotFoundScreen } from "../websites/recipe-website/common/components/WayBack/NotFoundScreen";
import {
  ErrorScreen,
  needsReload,
} from "../websites/recipe-website/common/components/WayBack/ErrorScreen";
import {
  CrashScreen,
  readLook,
} from "../websites/recipe-website/common/components/WayBack/CrashScreen";

const field = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: "Search recipes" });
const wayTo = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("class");
  document.documentElement.removeAttribute("style");
  document.head.innerHTML = "";
});

describe("missingAt", () => {
  it.each([
    ["/recipe/best-ever-brownies", "recipe", "best ever brownies"],
    ["/recipe/best-ever-brownies/edit", "recipe", "best ever brownies"],
    ["/recipe/best-ever-brownies.html", "recipe", "best ever brownies"],
    ["/recipe/cr%C3%A8me-br%C3%BBl%C3%A9e", "recipe", "crème brûlée"],
    /* Nothing a search would take for its own language. */
    ["/recipe/tag:pie%20(or)-%22cake%22", "recipe", "tag pie or cake"],
    ["/recipe/50%-off", "recipe", "50 off"],
    ["/group/week-of-oct-19", "plan", "week of oct 19"],
    ["/tags/weeknight", "tag", "weeknight"],
    ["/holidays/christmas", "holiday", "christmas"],
    ["/best-ever-brownies", "page", "best ever brownies"],
    ["/settings/no-such-page", "page", ""],
    ["/recipe", "page", "recipe"],
    ["/", "page", ""],
    [null, "page", ""],
  ])("%s", (pathname, what, search) => {
    expect(missingAt(pathname)).toEqual({ what, search });
  });
});

describe("NotFoundScreen", () => {
  it("names what is missing, starts the search with it, and leads out", () => {
    at.pathname = "/recipe/best-ever-brownies";
    render(<NotFoundScreen />);
    screen.getByRole("heading", { name: "We can’t find that recipe" });
    expect(field().value).toBe("best ever brownies");
    expect(field().name).toBe("q");
    expect(screen.getByRole("search").getAttribute("action")).toBe("/search");
    expect(wayTo("Recipes")).toBe("/recipes");
    expect(wayTo("Home")).toBe("/");
  });

  it("says only “page” in the public site's one 404 file, until it runs", () => {
    at.pathname = "/_not-found";
    const file = renderToString(<NotFoundScreen oneFile />);
    expect(file).toContain("We can’t find that page");
    expect(file).not.toContain("not found");

    /* The same file, opened at a recipe's address: no hydration mismatch. */
    at.pathname = "/recipe/best-ever-brownies";
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = file;
    const recovered = vi.fn();
    render(<NotFoundScreen oneFile />, {
      container,
      hydrate: true,
      onRecoverableError: recovered,
    });
    expect(recovered).not.toHaveBeenCalled();
    screen.getByRole("heading", { name: "We can’t find that recipe" });
    expect(field().value).toBe("best ever brownies");
    container.remove();
  });
});

describe("ErrorScreen", () => {
  it("tries the page again, and gives the server's error number", () => {
    const retry = vi.fn();
    const error = Object.assign(new Error("boom"), { digest: "123456" });
    render(<ErrorScreen error={error} retry={retry} />);
    screen.getByRole("heading", { name: "Something went wrong here" });
    screen.getByText("Error number 123456");
    /* What was thrown is for the log, never for the page. */
    expect(screen.queryByText(/boom/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
    expect(wayTo("Recipes")).toBe("/recipes");
    expect(wayTo("Home")).toBe("/");
  });

  it("draws whatever was thrown", () => {
    for (const thrown of [undefined, null, "a string", 7, {}]) {
      render(<ErrorScreen error={thrown} retry={() => {}} />);
      screen.getByRole("button", { name: "Try again" });
      expect(screen.queryByText(/Error number/)).toBeNull();
      cleanup();
    }
  });

  it("loads the app again when a newer build took the page's code away", () => {
    const gone = new Error("Failed to load chunk");
    gone.name = "ChunkLoadError";
    expect(needsReload(gone)).toBe(true);
    expect(needsReload(new Error("boom"))).toBe(false);
    expect(needsReload("ChunkLoadError")).toBe(false);
  });
});

describe("CrashScreen", () => {
  it("is a document of its own, whose links and search are the browser's", () => {
    render(<CrashScreen error={new Error("boom")} retry={() => {}} />, {
      container: document,
    });
    screen.getByRole("heading", { level: 1, name: "Something went wrong" });
    screen.getByRole("button", { name: "Try again" });
    expect(screen.getByRole("search").getAttribute("action")).toBe("/search");
    expect(wayTo("Recipes")).toBe("/recipes");
    expect(document.documentElement.className).toBe("fonts dark");
  });

  it("keeps the look the app had", () => {
    document.documentElement.className = "x light";
    document.head.innerHTML =
      "<style data-theme-default>:root{--primary:red}</style>";
    localStorage.setItem("theme", "dark");
    expect(readLook()).toEqual({ mode: "light", css: ":root{--primary:red}" });
  });

  it("takes this device's choice when the app never drew, else dark", () => {
    expect(readLook().mode).toBe("dark");
    localStorage.setItem("theme", "light");
    expect(readLook().mode).toBe("light");
    /* A browser that can't answer is not another crash. */
    localStorage.setItem("theme", "system");
    vi.stubGlobal("matchMedia", () => {
      throw new Error("no");
    });
    expect(readLook().mode).toBe("dark");
    vi.unstubAllGlobals();
  });
});
