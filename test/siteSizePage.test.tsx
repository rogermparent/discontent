import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const where = vi.hoisted(() => ({ root: "" }));
vi.mock(
  "../websites/recipe-website/editor/src/app/(editor)/(settings)/export/availability",
  () => ({ getExportDirectory: () => where.root }),
);

import { SiteSize } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/export/SiteSize";

/* What Settings › Export says of the last build's size. */
describe("the public site's size on the Export page", () => {
  beforeEach(() => {
    where.root = mkdtempSync(path.join(tmpdir(), "site-size-"));
  });
  afterEach(() => {
    cleanup();
    rmSync(where.root, { recursive: true, force: true });
  });
  const build = (files: number) => {
    const recipe = path.join(where.root, "out", "recipe");
    mkdirSync(recipe, { recursive: true });
    writeFileSync(path.join(where.root, "out", "index.html"), "");
    for (let index = 1; index < files; index++) {
      const type = index % 10 === 1 ? "html" : "txt";
      writeFileSync(path.join(recipe, `${index}.${type}`), "");
    }
  };

  it("says nothing before the first build", () => {
    const { container } = render(<SiteSize />);
    expect(container.innerHTML).toBe("");
  });

  it("gives the count and the room left", () => {
    build(101);
    render(<SiteSize />);
    expect(screen.getByTestId("site-size").textContent).toBe(
      "The last build has 101 files, and Cloudflare Pages takes 20,000. Room for about 1,970 more recipes.",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("warns while there is still room", () => {
    build(16_001);
    render(<SiteSize />);
    expect(screen.getByRole("status").textContent).toBe(
      "The site is nearly full. The last build has 16,001 files, and Cloudflare Pages takes 20,000. Room for about 399 more recipes.",
    );
  });

  it("says when Deploy will refuse it", () => {
    build(20_001);
    render(<SiteSize />);
    expect(screen.getByRole("status").textContent).toBe(
      "Too many files to deploy. The last build has 20,001 files, and Cloudflare Pages takes 20,000. Deploy will refuse it.",
    );
  });
});
