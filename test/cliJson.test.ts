// @vitest-environment node
//
// The one thing `curation.test.ts` cannot check: that the *process* behaves.
//
// Everything here is about the boundary rather than the logic — that `--json`
// puts exactly one object on stdout and nothing else, that the exit code says
// which kind of failure it was (2 for a slug conflict, 1 for the rest), and
// that a plain `tsx` process can open this engine at all. The last one is the
// point of the whole phase and is exactly what an in-process test cannot prove:
// a stray `next/*` import or an `unstable_cache` read fails only when a real
// Node process runs the file.
//
// So these cases spawn the CLI. That costs a few seconds each — hence the
// explicit 30 s timeouts, since vitest's default is 5 s (fact 11) — and it
// rules out the network cases, because `fetch` cannot be stubbed in a child.
//
// 66t1: split in two at its describe blocks — this file, and the import
// tooling in `cliImport.test.ts` — so the two halves run in parallel
// workers. Alone it was 332 s of a 436 s unit run on CI. Each file starts
// from the same seeded repository (`cliProcess.ts`).

import { execa } from "execa";
import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer } from "http";
import type { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cliRunner, createCliContent, EDITOR_DIR, TIMEOUT } from "./cliProcess";

let contentDirectory: string;

beforeAll(async () => {
  contentDirectory = await createCliContent();
});

afterAll(async () => {
  await rm(contentDirectory, { recursive: true, force: true });
});

const run = cliRunner(() => contentDirectory);

describe("the CLI as a process", () => {
  it(
    "prints one object for list --json",
    async () => {
      const result = await run(["list", "--json"]);
      expect(result.exitCode).toBe(0);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.total).toBe(1);
      expect(parsed.recipes[0].slug).toBe("first-recipe");
    },
    TIMEOUT,
  );

  it(
    "prints one object for group list --json",
    async () => {
      const result = await run(["group", "list", "--json"]);
      expect(result.exitCode).toBe(0);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.groups).toHaveLength(1);
      expect(parsed.groups[0]).toMatchObject({
        slug: "week-one",
        kind: "meal-plan",
        itemCount: 1,
      });
    },
    TIMEOUT,
  );

  it(
    "prints one object for tags --json",
    async () => {
      /*
       * The fixture recipe carries no tags, so the interesting part is the
       * *shape*: the CLI's contract is one JSON object, which is why `tags`
       * answers `{tags}` rather than a bare array (D12).
       */
      const result = await run(["tags", "--json"]);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ tags: [] });
    },
    TIMEOUT,
  );

  it(
    "exits 1 with a group_cycle object for `group add <g> --group <g>`",
    async () => {
      /*
       * The 23c flag through a real process: `--group` names a sub-group where
       * the positional names a recipe, and a group that would contain itself is
       * refused before anything is written — so this case needs no fixture of
       * its own and leaves the corpus exactly as it found it.
       */
      const result = await run([
        "group",
        "add",
        "week-one",
        "--group",
        "week-one",
        "--json",
      ]);
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout)).toEqual({
        error: {
          code: "group_cycle",
          message: expect.stringContaining("week-one"),
          groups: ["week-one", "week-one"],
        },
      });
    },
    TIMEOUT,
  );

  it(
    "adds an item with --scale and shows it, in JSON and in text",
    async () => {
      /*
       * Epic 32, D4. Its own plan, so the shared `week-one` fixture the other
       * cases count stays one item long.
       */
      const created = await run([
        "group",
        "create",
        "--name",
        "Scaled Week",
        "--slug",
        "scaled-week",
        "--item",
        "first-recipe:Mon@1/2",
        "--json",
      ]);
      expect(created.exitCode).toBe(0);

      const added = await run([
        "group",
        "add",
        "scaled-week",
        "first-recipe",
        "--label",
        "Tue",
        "--scale",
        "2",
        "--json",
      ]);
      expect(added.exitCode).toBe(0);

      const shown = await run(["group", "show", "scaled-week", "--json"]);
      expect(JSON.parse(shown.stdout).group.items).toEqual([
        { recipe: "first-recipe", label: "Mon", scale: "1/2" },
        { recipe: "first-recipe", label: "Tue", scale: "2" },
      ]);

      const text = await run(["group", "show", "scaled-week"]);
      expect(text.stdout).toContain("Tue — First Recipe (first-recipe) ×2");

      const refused = await run([
        "group",
        "add",
        "scaled-week",
        "first-recipe",
        "--scale",
        "0",
        "--json",
      ]);
      expect(refused.exitCode).not.toBe(0);
      expect(JSON.parse(refused.stdout).error).toMatchObject({
        code: "validation",
        issues: [{ path: "scale" }],
      });
    },
    /* Five processes, at the ~4 s a `tsx` start costs. */
    TIMEOUT * 3,
  );

  it(
    "prints one object for git log --json",
    async () => {
      /*
       * 23d, and the only thing that proves the git seats survive the trip
       * through a real `tsx` process: `simple-git` spawns a child, and the
       * seeded commits above are what it has to find. `--type recipe --slug`
       * also exercises the pathspec the content config produces, which is the
       * part a wrong `uploadsDirectory` would silently widen.
       */
      const result = await run([
        "git",
        "log",
        "--type",
        "recipe",
        "--slug",
        "first-recipe",
        "--json",
      ]);
      expect(result.exitCode).toBe(0);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.hasMore).toBe(false);
      expect(parsed.commits).toHaveLength(1);
      expect(parsed.commits[0]).toMatchObject({
        message: "Add new recipes: first-recipe",
        files: ["recipes/data/first-recipe/recipe.json"],
      });
    },
    TIMEOUT,
  );

  it(
    "exits 1 with a not_found object for a missing recipe",
    async () => {
      const result = await run(["show", "missing", "--json"]);
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout).error.code).toBe("not_found");
    },
    TIMEOUT,
  );

  it(
    "exits 2 with a slug_conflict object for a duplicate create",
    async () => {
      const result = await execa(
        "pnpm",
        [
          "exec",
          "tsx",
          "cli/index.ts",
          "create",
          "--stdin",
          "--json",
          "--content-dir",
          contentDirectory,
        ],
        {
          cwd: EDITOR_DIR,
          reject: false,
          input: JSON.stringify({ name: "First Recipe" }),
          env: { ...process.env, CONTENT_DIRECTORY: undefined },
        },
      );
      expect(result.exitCode).toBe(2);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.error.code).toBe("slug_conflict");
      expect(parsed.error.slug).toBe("first-recipe");
    },
    TIMEOUT,
  );

  /*
   * 22d. Two things in one case, and neither needs a server: that `--remote`
   * actually *selects* the HTTP backend — a local read would have succeeded
   * against the seeded tmpdir, so a passing `list` here would mean the flag was
   * ignored — and that a transport failure arrives as the CLI's own error
   * object rather than an unhandled `fetch failed`. Port 9 is discard: nothing
   * listens there by definition.
   */
  it(
    "reports an unreachable --remote as one internal error object",
    async () => {
      const result = await run([
        "--remote",
        "http://127.0.0.1:9",
        "list",
        "--json",
      ]);
      expect(result.exitCode).toBe(1);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.error.code).toBe("internal");
      expect(parsed.error.message).toContain("Could not reach");
    },
    TIMEOUT,
  );

  /*
   * 25d. A bare `inventory` is `inventory list` — the one table command with
   * a default — and the items are positionals, quoted when they have spaces.
   *
   * 46b: this was one case of eleven processes inside 30 s, which flaked on a
   * loaded machine; it is three now, run in order on the one content
   * directory, so the two `make` cases see the two items added here.
   */
  it(
    "keeps the inventory: bare list and add, a matcher as text",
    async () => {
      const empty = await run(["inventory", "--json"]);
      expect(empty.exitCode).toBe(0);
      expect(JSON.parse(empty.stdout)).toMatchObject({ items: [] });

      const added = await run([
        "inventory",
        "add",
        "simple syrup",
        "Gnista",
        "--json",
      ]);
      expect(added.exitCode).toBe(0);
      expect(JSON.parse(added.stdout)).toMatchObject({
        items: ["Gnista", "simple syrup"],
        changed: true,
      });
      /* 42m2: the matcher round-trips as text; "beans" is already it. */
      const matcher = await run(["inventory", "add", "any bean", "--json"]);
      expect(JSON.parse(matcher.stdout)).toMatchObject({
        added: ["any bean"],
      });
      const again = await run(["inventory", "add", "beans", "--json"]);
      expect(JSON.parse(again.stdout)).toMatchObject({ changed: false });
      const removed = await run(["inventory", "remove", "any bean", "--json"]);
      expect(removed.exitCode).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "makes from the inventory as one object, the staples on or off",
    async () => {
      const make = await run(["inventory", "make", "-tag:drink", "--json"]);
      expect(make.exitCode).toBe(0);
      expect(JSON.parse(make.stdout)).toMatchObject({
        query: "-tag:drink",
        inventory: 2,
        staples: true,
      });
      expect(JSON.parse(make.stdout)).not.toHaveProperty("beanSwap");
      /* U5: `--no-staples` turns the pantry staples off. */
      const strict = await run([
        "inventory",
        "make",
        "-tag:drink",
        "--no-staples",
        "--json",
      ]);
      expect(strict.exitCode).toBe(0);
      expect(JSON.parse(strict.stdout)).toMatchObject({
        query: "-tag:drink",
        staples: false,
      });
    },
    TIMEOUT,
  );

  it(
    "makes with --query, --feature and the saved staples, and refuses a usage error",
    async () => {
      /*
       * 41i: `--query` (a dashed value after a space too) and a repeatable
       * `--feature`, as /make features; the editor's saved staples, from a
       * settings directory of the test's own.
       */
      const settingsDirectory = await mkdtemp(join(tmpdir(), "cli-settings-"));
      try {
        await writeFile(
          join(settingsDirectory, "settings.json"),
          JSON.stringify({ makeStaples: ["salt", "gin"] }),
        );
        const featured = await run(
          [
            "inventory",
            "make",
            "--query",
            "-tag:drink",
            "--feature",
            "lime",
            "--feature",
            "gin",
            "--json",
          ],
          {
            SETTINGS_DIRECTORY: settingsDirectory,
            RECIPE_EDITOR_URL: "http://editor.test:3000",
          },
        );
        expect(featured.exitCode).toBe(0);
        expect(JSON.parse(featured.stdout)).toMatchObject({
          query: "-tag:drink",
          scope: "-tag:drink ingredient:lime ingredient:gin",
          features: ["lime", "gin"],
          link: "http://editor.test:3000/make?q=-tag%3Adrink+ingredient%3Alime+ingredient%3Agin",
          alwaysHave: ["salt", "gin"],
          total: 0,
        });
      } finally {
        await rm(settingsDirectory, { recursive: true, force: true });
      }
      const twice = await run([
        "inventory",
        "make",
        "tag:drink",
        "--query",
        "tag:drink",
        "--json",
      ]);
      expect(twice.exitCode).not.toBe(0);
      expect(JSON.parse(twice.stdout).error.code).toBe("usage");

      const usage = await run(["inventory", "add", "--json"]);
      expect(usage.exitCode).not.toBe(0);
      expect(JSON.parse(usage.stdout).error.code).toBe("usage");
    },
    TIMEOUT,
  );

  /* 43m, in a case of its own (each `run` is a process: one case's 30 s). */
  it(
    "ignores --no-bean-swaps, and takes a pattern item or refuses a broken one",
    async () => {
      const make = await run(["inventory", "make", "-tag:drink", "--json"]);
      expect(make.exitCode).toBe(0);
      /* 43m: `--no-bean-swaps` is still accepted, and changes nothing. */
      const noSwaps = await run([
        "inventory",
        "make",
        "-tag:drink",
        "--no-bean-swaps",
        "--json",
      ]);
      expect(noSwaps.exitCode).toBe(0);
      expect(JSON.parse(noSwaps.stdout)).toEqual(JSON.parse(make.stdout));
      /* 43m: a pattern item goes in whole; a broken one is a validation error. */
      const pattern = await run([
        "inventory",
        "add",
        "/may(o|onnaise)/",
        "--json",
      ]);
      expect(JSON.parse(pattern.stdout)).toMatchObject({
        added: ["/may(o|onnaise)/"],
      });
      const broken = await run(["inventory", "add", "/may(/", "--json"]);
      expect(broken.exitCode).not.toBe(0);
      expect(JSON.parse(broken.stdout).error.code).toBe("validation");
      await run(["inventory", "remove", "/may(o|onnaise)/", "--json"]);
    },
    TIMEOUT,
  );

  /*
   * 35c. A bare `shopping` is the list as text (its `--json` the whole read),
   * lines and names are positionals, and `clear` refuses a pipe without
   * `--yes`. Cleared at the end, so the cases around it see no list.
   */
  it(
    "keeps the shopping list: bare list, add, check by name, settings, guarded clear",
    async () => {
      const empty = await run(["shopping"]);
      expect(empty.exitCode).toBe(0);
      expect(empty.stdout.trim()).toBe("The list is empty.");

      const added = await run([
        "shopping",
        "add",
        "2 lemons",
        "paper towels",
        "--json",
      ]);
      expect(added.exitCode).toBe(0);
      expect(JSON.parse(added.stdout)).toMatchObject({
        changed: true,
        added: [
          { text: "2 lemons", manual: true },
          { text: "paper towels", manual: true },
        ],
      });

      const checked = await run(["shopping", "check", "lemons", "--json"]);
      expect(checked.exitCode).toBe(0);
      expect(JSON.parse(checked.stdout).updated).toHaveLength(1);

      const settings = await run([
        "shopping",
        "settings",
        "set",
        "features.aisles",
        "off",
        "--json",
      ]);
      expect(settings.exitCode).toBe(0);
      expect(JSON.parse(settings.stdout).settings.features.aisles).toBe(false);

      const read = await run(["shopping", "--json"]);
      const parsed = JSON.parse(read.stdout);
      expect(Object.keys(parsed).sort()).toEqual([
        "items",
        "layers",
        /* 50d: which list was read. */
        "list",
        "merges",
        "path",
        "proposals",
        "rules",
        "settings",
        "text",
        "view",
      ]);
      expect(parsed.text).toBe("paper towels");

      /* 50a: a change through the CLI, listed, then cleared with the list. */
      const ids = (parsed.items as { id: string; text: string }[])
        .filter((each) => each.text === "paper towels")
        .map((each) => each.id);
      const changeFile = join(tmpdir(), `change-${process.pid}.json`);
      await writeFile(
        changeFile,
        JSON.stringify({
          ops: [{ op: "rename", ids, name: "kitchen roll" }],
        }),
      );
      try {
        const added = await run([
          "shopping",
          "change",
          "add",
          "--file",
          changeFile,
          "--json",
        ]);
        expect(added.exitCode).toBe(0);
        expect(JSON.parse(added.stdout).layer.on).toBe(true);
      } finally {
        await rm(changeFile, { force: true });
      }
      const listed = await run(["shopping", "changes"]);
      expect(listed.stdout).toMatch(
        /\[on\]\s+Rename paper towels? to kitchen roll\s+— you/,
      );
      const asWritten = await run(["shopping", "list", "--as-written"]);
      expect(asWritten.stdout.trim()).toBe("paper towels");

      const refused = await run(["shopping", "clear", "--all", "--json"]);
      expect(refused.exitCode).not.toBe(0);
      expect(JSON.parse(refused.stdout).error.code).toBe("usage");

      const cleared = await run(["shopping", "clear", "--all", "--yes"]);
      expect(cleared.exitCode).toBe(0);
      expect(cleared.stdout.trim()).toBe("Cleared 2 items; 0 items left");
    },
    /* Ten CLI processes, each a `tsx` start. */
    TIMEOUT * 3,
  );

  /*
   * 50d: saved lists from the CLI — `shopping lists new`, `--list` by name
   * on an add, the lists with their counts, and `rm` (kept, hidden). The
   * main list is untouched.
   */
  it(
    "keeps saved lists: lists new, --list, lists, rm",
    async () => {
      const made = await run(["shopping", "lists", "new", "Party", "--json"]);
      expect(made.exitCode, made.stdout).toBe(0);
      const { list } = JSON.parse(made.stdout);
      expect(list).toMatchObject({ name: "Party", items: 0 });

      const added = await run([
        "shopping",
        "add",
        "balloons",
        "--list",
        "party",
        "--json",
      ]);
      expect(added.exitCode, added.stdout).toBe(0);
      expect(JSON.parse(added.stdout).items).toHaveLength(1);

      const lists = await run(["shopping", "lists"]);
      expect(lists.exitCode).toBe(0);
      expect(lists.stdout).toContain(`${list.id}  Party · 1 item`);
      const main = await run(["shopping", "--json"]);
      expect(JSON.parse(main.stdout).items).toEqual([]);

      const removed = await run(["shopping", "lists", "rm", list.id, "--json"]);
      expect(removed.exitCode, removed.stdout).toBe(0);
      expect(JSON.parse(removed.stdout).list.archived).toBe(true);
    },
    /* Five CLI processes. */
    TIMEOUT * 2,
  );

  /*
   * 49a. "Same thing, different names" from the CLI: `shopping merges`
   * lists the open proposal, `merge <id>` answers it (with a name), `split`
   * deletes the decision, `keep-apart` hides the proposal. Cleared at the
   * end, so the cases around it see no list and no decision.
   */
  it(
    "answers merge proposals: shopping merges, merge, split, keep-apart",
    async () => {
      const added = await run([
        "shopping",
        "add",
        "1 cup white flour",
        "2 cups AP flour",
        "--json",
      ]);
      expect(added.exitCode, added.stdout).toBe(0);

      const listed = await run(["shopping", "merges", "--json"]);
      expect(listed.exitCode).toBe(0);
      const { proposals, merges } = JSON.parse(listed.stdout);
      expect(merges).toEqual([]);
      expect(proposals).toHaveLength(1);
      expect(proposals[0]).toMatchObject({
        name: "all-purpose flour",
        amount: "3 cups",
        estimated: false,
        line: "3 cups all-purpose flour",
        reason: "Both are all-purpose flour",
      });
      expect(proposals[0].rows.map((row: { key: string }) => row.key)).toEqual([
        "white flour",
        "all purpose flour",
      ]);
      const id: string = proposals[0].id;
      const text = await run(["shopping", "merges"]);
      expect(text.stdout).toContain(`${id}  → 3 cups all-purpose flour`);
      expect(text.stdout).toContain("    1 cup white flour");

      const merged = await run([
        "shopping",
        "merge",
        id,
        "--name",
        "flour",
        "--json",
      ]);
      expect(merged.exitCode, merged.stdout).toBe(0);
      expect(JSON.parse(merged.stdout)).toMatchObject({
        changed: true,
        decision: {
          id,
          keys: ["all purpose flour", "white flour"],
          status: "merged",
          name: "flour",
        },
      });
      /* The aisles switch is as the case above left it: off. */
      expect((await run(["shopping"])).stdout.trim()).toMatch(
        /(?:^|\n)3 cups flour$/,
      );

      const split = await run(["shopping", "split", id, "--json"]);
      expect(JSON.parse(split.stdout)).toMatchObject({
        changed: true,
        removed: [id],
      });

      const apart = await run(["shopping", "keep-apart", id]);
      expect(apart.exitCode).toBe(0);
      expect(apart.stdout).toContain(
        `Kept apart all purpose flour + white flour (${id})`,
      );
      const none = await run(["shopping", "merges", "--json"]);
      expect(JSON.parse(none.stdout).proposals).toEqual([]);

      const unknown = await run([
        "shopping",
        "merge",
        "0123456789abcdef",
        "--json",
      ]);
      expect(unknown.exitCode).not.toBe(0);
      expect(JSON.parse(unknown.stdout).error.code).toBe("not_found");

      await run(["shopping", "split", id]);
      const cleared = await run(["shopping", "clear", "--all", "--yes"]);
      expect(cleared.exitCode).toBe(0);
    },
    /* Ten CLI processes, each a `tsx` start. */
    TIMEOUT * 3,
  );

  /*
   * 40c. `shopping remove --for <slug>` (39-Dc3): what a sub-recipe's
   * expansion added goes, the linking recipe's own line stays. The two
   * recipes and the list go again before the case ends, so the cases below
   * count what they counted.
   */
  it(
    "removes what a sub-recipe added with shopping remove --for",
    async () => {
      for (const recipe of [
        {
          name: "Simple Syrup",
          ingredients: ["1/2 cup sugar", "1/2 cup water"],
        },
        {
          name: "Lemonade",
          ingredients: [
            "1 cup lemon juice",
            "1 batch [Simple Syrup](/recipe/simple-syrup)",
          ],
        },
      ]) {
        const created = await run(
          ["create", "--stdin", "--json"],
          {},
          JSON.stringify(recipe),
        );
        expect(created.exitCode, created.stdout).toBe(0);
      }
      const added = await run([
        "shopping",
        "add",
        "--recipe",
        "lemonade",
        "--json",
      ]);
      expect(JSON.parse(added.stdout).items).toHaveLength(3);

      const both = await run([
        "shopping",
        "remove",
        "--for",
        "simple-syrup",
        "--recipe",
        "lemonade",
        "--json",
      ]);
      expect(both.exitCode).not.toBe(0);
      expect(JSON.parse(both.stdout).error.code).toBe("usage");
      /* An empty slug is a usage slip too (40c review). */
      const empty = await run(["shopping", "remove", "--for", "", "--json"]);
      expect(empty.exitCode).not.toBe(0);
      expect(JSON.parse(empty.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("--for needs a slug"),
      });

      const removed = await run([
        "shopping",
        "remove",
        "--for",
        "simple-syrup",
      ]);
      expect(removed.exitCode).toBe(0);
      expect(removed.stdout.trim()).toBe("Removed 2 items");
      const read = await run(["shopping", "--json"]);
      expect(
        JSON.parse(read.stdout).items.map(
          (item: { text: string }) => item.text,
        ),
      ).toEqual(["1 cup lemon juice"]);

      await run(["shopping", "clear", "--all", "--yes"]);
      for (const slug of ["lemonade", "simple-syrup"]) {
        const deleted = await run(["delete", slug, "--yes", "--json"]);
        expect(deleted.exitCode, deleted.stdout).toBe(0);
      }
    },
    /* Ten CLI processes. */
    TIMEOUT * 3,
  );

  /*
   * 31c. The `term` table end to end, one object per call, and the two
   * destructive subcommands refuse a pipe without `--yes`. The tag is taken
   * back off before the case ends, so the cases above stay as they were.
   */
  it(
    "runs the term table: create, assign, get, list, and a guarded delete",
    async () => {
      const created = await run([
        "term",
        "create",
        "--label",
        "Weeknight",
        "--description",
        "Fast enough for a Tuesday.",
        "--json",
      ]);
      expect(created.exitCode).toBe(0);
      expect(JSON.parse(created.stdout)).toMatchObject({
        slug: "weeknight",
        url: "/tags/weeknight",
        tag: "weeknight",
      });

      const assigned = await run([
        "term",
        "assign",
        "weeknight",
        "--add",
        "first-recipe",
        "--json",
      ]);
      expect(assigned.exitCode).toBe(0);
      expect(JSON.parse(assigned.stdout)).toMatchObject({
        updated: ["first-recipe"],
        missing: [],
      });

      /* 32-close: `--add a b` used to write `a` and drop `b` unannounced. */
      const stray = await run([
        "term",
        "assign",
        "weeknight",
        "--add",
        "first-recipe",
        "second-recipe",
        "--json",
      ]);
      expect(stray.exitCode).not.toBe(0);
      expect(JSON.parse(stray.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("second-recipe"),
      });

      const got = await run(["term", "get", "weeknight", "--json"]);
      expect(got.exitCode).toBe(0);
      expect(JSON.parse(got.stdout)).toMatchObject({
        slug: "weeknight",
        record: { description: "Fast enough for a Tuesday." },
        counts: { own: 1, withDescendants: 1 },
        recipes: ["first-recipe"],
      });

      const listed = await run(["term", "list", "--records", "--json"]);
      expect(listed.exitCode).toBe(0);
      expect(JSON.parse(listed.stdout).terms).toEqual([
        { slug: "weeknight", label: "Weeknight", count: 1, record: true },
      ]);

      /* Carried, so refused — and without `--yes` it never gets that far. */
      const unconfirmed = await run(["term", "delete", "weeknight", "--json"]);
      expect(JSON.parse(unconfirmed.stdout).error.code).toBe("usage");
      const inUse = await run([
        "term",
        "delete",
        "weeknight",
        "--yes",
        "--json",
      ]);
      expect(inUse.exitCode).toBe(1);
      expect(JSON.parse(inUse.stdout).error).toMatchObject({
        code: "term_in_use",
        recipes: ["first-recipe"],
      });

      const deleted = await run([
        "term",
        "delete",
        "weeknight",
        "--unassign",
        "--yes",
        "--json",
      ]);
      expect(deleted.exitCode).toBe(0);
      expect(JSON.parse(deleted.stdout)).toMatchObject({
        slug: "weeknight",
        deleted: true,
        recipes: ["first-recipe"],
      });
    },
    TIMEOUT * 5,
  );

  /*
   * 32i. `--alias` on create and update: `tag:<alias>` finds the term's
   * carriers, `--clear-aliases` clears, a clash is a validation error. The
   * term goes again before the case ends.
   */
  it(
    "takes --alias on term create / update, and search follows it",
    async () => {
      const created = await run([
        "term",
        "create",
        "--label",
        "Supper",
        "--alias",
        "Dinner Time",
        "--alias",
        "evening meal",
        "--json",
      ]);
      expect(created.exitCode).toBe(0);
      await run(["term", "assign", "supper", "--add", "first-recipe"]);

      const got = await run(["term", "get", "supper", "--json"]);
      expect(JSON.parse(got.stdout)).toMatchObject({
        aliases: ["dinner time", "evening meal"],
      });
      const found = await run(["search", "tag:dinner-time", "--json"]);
      expect(found.exitCode).toBe(0);
      expect(
        JSON.parse(found.stdout).recipes.map(
          (row: { slug: string }) => row.slug,
        ),
      ).toEqual(["first-recipe"]);

      const replaced = await run([
        "term",
        "update",
        "supper",
        "--alias",
        "tea",
        "--json",
      ]);
      expect(replaced.exitCode).toBe(0);
      expect(
        JSON.parse((await run(["term", "get", "supper", "--json"])).stdout)
          .record.aliases,
      ).toEqual(["tea"]);

      const both = await run([
        "term",
        "update",
        "supper",
        "--alias",
        "x",
        "--clear-aliases",
        "--json",
      ]);
      expect(JSON.parse(both.stdout).error.code).toBe("usage");

      const clash = await run([
        "term",
        "update",
        "supper",
        "--alias",
        "supper",
        "--json",
      ]);
      expect(clash.exitCode).toBe(1);
      expect(JSON.parse(clash.stdout).error).toMatchObject({
        code: "validation",
        issues: [{ path: "aliases.0" }],
      });

      const cleared = await run([
        "term",
        "update",
        "supper",
        "--clear-aliases",
        "--json",
      ]);
      expect(cleared.exitCode).toBe(0);
      expect(
        JSON.parse((await run(["term", "get", "supper", "--json"])).stdout),
      ).not.toHaveProperty("aliases");

      const deleted = await run([
        "term",
        "delete",
        "supper",
        "--unassign",
        "--yes",
        "--json",
      ]);
      expect(deleted.exitCode).toBe(0);
    },
    TIMEOUT * 6,
  );

  /*
   * 35-D10. An `--add` of a recipe that does not exist is refused whole;
   * `--force` lets it through as `missing`, and the exit code still says so.
   */
  it(
    "refuses term assign of an unknown recipe, and exits 1 when forced past it",
    async () => {
      const refused = await run([
        "term",
        "assign",
        "d10-check",
        "--add",
        "first-recipe",
        "--add",
        "nope",
        "--json",
      ]);
      expect(refused.exitCode).toBe(1);
      expect(JSON.parse(refused.stdout).error).toMatchObject({
        code: "unknown_recipe",
        recipes: ["nope"],
      });
      const untouched = await run(["show", "first-recipe", "--json"]);
      expect(JSON.parse(untouched.stdout).recipe.tags ?? []).not.toContain(
        "d10-check",
      );

      const forced = await run([
        "term",
        "assign",
        "d10-check",
        "--add",
        "nope",
        "--force",
        "--json",
      ]);
      expect(forced.exitCode).toBe(1);
      expect(JSON.parse(forced.stdout)).toMatchObject({
        updated: [],
        missing: ["nope"],
        warnings: [expect.stringContaining('No recipe "nope"')],
      });
      expect(forced.stderr).toContain('No recipe "nope"');
    },
    TIMEOUT * 3,
  );

  /*
   * 35-D11. The CLI reads `RECIPE_API_TOKEN` from the editor's `.env` — here
   * a file of the test's own through `RECIPE_ENV_FILE` — so `--notify` sends
   * it; the rest of the file (`RECIPE_API_URL`, `CONTENT_DIRECTORY`) is not
   * read, or this local write would have gone to port 9; and a token already
   * in the environment beats the file's.
   */
  it(
    "loads the token from the editor env file for --notify, and nothing else",
    async () => {
      const seen: (string | undefined)[] = [];
      const editor = createServer((request, response) => {
        if (request.method === "POST" && request.url === "/api/revalidate") {
          seen.push(request.headers.authorization);
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end("{}");
      });
      await new Promise<void>((resolve) =>
        editor.listen(0, "127.0.0.1", resolve),
      );
      const editorUrl = `http://127.0.0.1:${(editor.address() as AddressInfo).port}`;
      const envDirectory = await mkdtemp(join(tmpdir(), "cli-env-"));
      const envFile = join(envDirectory, ".env");
      await writeFile(
        envFile,
        [
          "RECIPE_API_TOKEN=rcp_from_file",
          "RECIPE_API_URL=http://127.0.0.1:9",
          "CONTENT_DIRECTORY=/nonexistent",
        ].join("\n"),
      );
      const notify = (token?: string) =>
        execa(
          "pnpm",
          [
            "exec",
            "tsx",
            "cli/index.ts",
            "term",
            "assign",
            "d11-check",
            "--remove",
            "first-recipe",
            "--notify",
            "--editor-url",
            editorUrl,
            "--json",
            "--content-dir",
            contentDirectory,
          ],
          {
            cwd: EDITOR_DIR,
            reject: false,
            env: {
              ...process.env,
              CONTENT_DIRECTORY: undefined,
              RECIPE_API_URL: undefined,
              RECIPE_API_TOKEN: token,
              RECIPE_EDITOR_URL: undefined,
              RECIPE_ENV_FILE: envFile,
            },
          },
        );
      try {
        /* `""` is unset, as `.mcp.json` passes it (T27). */
        const fromFile = await notify("");
        expect(fromFile.exitCode).toBe(0);
        expect(JSON.parse(fromFile.stdout)).toMatchObject({
          unchanged: ["first-recipe"],
        });
        expect(fromFile.stderr).toContain("Notified");

        const fromEnv = await notify("rcp_from_env");
        expect(fromEnv.exitCode).toBe(0);
        expect(seen).toEqual(["Bearer rcp_from_file", "Bearer rcp_from_env"]);
      } finally {
        await new Promise((resolve) => editor.close(resolve));
        await rm(envDirectory, { recursive: true, force: true });
      }
    },
    TIMEOUT * 2,
  );

  /*
   * 42h. `holidays` lists and `holidays <slug>` reads a menu, as of `--date`,
   * from a plain `tsx` process — which is what proves the seat reaches 42e's
   * view model without a Next import.
   */
  it(
    "lists the holidays and reads one's menu, as of --date",
    async () => {
      expect(
        (await run(["term", "create", "--label", "Holidays", "--json"]))
          .exitCode,
      ).toBe(0);
      expect(
        (
          await run([
            "term",
            "create",
            "--label",
            "Halloween",
            "--parent",
            "holidays",
            "--json",
          ])
        ).exitCode,
      ).toBe(0);
      await run(["term", "assign", "halloween", "--add", "first-recipe"]);
      try {
        const listed = await run([
          "holidays",
          "--date",
          "2026-10-19",
          "--json",
        ]);
        expect(listed.exitCode).toBe(0);
        expect(JSON.parse(listed.stdout)).toMatchObject({
          today: "2026-10-19",
          total: 1,
          holidays: [
            {
              slug: "halloween",
              date: "2026-10-31",
              days: 12,
              countdown: "in 12 days",
              counts: { recipes: 1, dishes: 1, drinks: 0 },
            },
          ],
        });

        const menu = await run([
          "holidays",
          "halloween",
          "--date",
          "2026-10-31",
        ]);
        expect(menu.exitCode).toBe(0);
        expect(menu.stdout).toContain(
          "Halloween — halloween: Sat 31 Oct, today",
        );
        expect(menu.stdout).toContain("    First Recipe — first-recipe");

        const two = await run(["holidays", "halloween", "christmas", "--json"]);
        expect(two.exitCode).toBe(1);
        expect(JSON.parse(two.stdout).error.code).toBe("usage");

        const badDay = await run([
          "holidays",
          "--date",
          "2026-02-30",
          "--json",
        ]);
        expect(badDay.exitCode).toBe(1);
        expect(JSON.parse(badDay.stdout).error.code).toBe("validation");

        const missing = await run(["holidays", "nope", "--json"]);
        expect(missing.exitCode).toBe(1);
        expect(JSON.parse(missing.stdout).error).toMatchObject({
          code: "not_found",
          slug: "nope",
        });
      } finally {
        await run(["term", "assign", "halloween", "--remove", "first-recipe"]);
      }
    },
    TIMEOUT * 6,
  );
});
