// The todo page as a person uses it: tick, go back in time, put something
// back. A made-up history, and no server.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Timeline, TimelineSave } from "@discontent/cms/git/timelineView";
import { AgendaScreen } from "@discontent/todo-collection/components/AgendaScreen";
import { BringScreen } from "@discontent/todo-collection/components/BringScreen";
import { HomeScreen } from "@discontent/todo-collection/components/HomeScreen";
import { PlanScreen } from "@discontent/todo-collection/components/PlanScreen";
import { TodoScreen } from "@discontent/todo-collection/components/TodoScreen";
import { forgetTimers, startTimer } from "@discontent/timers/client/store";
import {
  withChange,
  type Timer,
  type TimerChange,
} from "@discontent/timers/timer";
import { dayHere } from "@discontent/todo-collection/controller/dates";
import type { TodoData } from "@discontent/todo-collection/controller/read";
import type {
  Todo,
  TodoButtons,
  WithId,
} from "@discontent/todo-collection/controller/types";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/* jsdom has none, and a checkbox in a form asks for one. */
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const START = Date.UTC(2026, 11, 20, 15);

/** Two lists, and two people who were apart for a while. */
function example(): TodoData {
  const versions: Timeline["versions"] = {};
  const saves: TimelineSave[] = [];
  const save = (
    id: string,
    by: string,
    parents: string[],
    ...changes: [string, object | null][]
  ) =>
    saves.push({
      id,
      by,
      parents,
      at: START + saves.length * 3_600_000,
      changes: changes.map(([key, record]) => {
        if (!record) return [key, null];
        const version = JSON.stringify(record);
        versions[version] = record as Record<string, unknown>;
        return [key, version];
      }),
    });
  const milk: Todo = { title: "Milk", done: false, list: "shop", position: 1 };
  const jam: Todo = { title: "Jam", done: false, list: "shop", position: 2 };
  const lamp: Todo = {
    title: "Fix the lamp",
    done: false,
    list: "home",
    position: 1,
  };
  save("s0", "Maya", [], ["list/shop", { name: "Shop", date: 1 }]);
  save("s1", "Maya", ["s0"], ["todo/milk", milk]);
  save("s2", "Maya", ["s1"], ["todo/jam", jam]);
  save("s3", "Leo", ["s2"], ["list/home", { name: "Home", date: 2 }]);
  save("s4", "Leo", ["s3"], ["todo/lamp", lamp]);
  save("m1", "Maya", ["s4"], ["todo/milk", { ...milk, done: true }]);
  save("l1", "Leo", ["s4"], ["todo/jam", null]);
  save("j", "Leo", ["l1", "m1"], ["todo/milk", { ...milk, done: true }]);
  return {
    now: {
      lists: [
        { id: "shop", name: "Shop", date: 1 },
        { id: "home", name: "Home", date: 2 },
      ],
      todos: [
        { ...milk, done: true, id: "milk" },
        { ...lamp, id: "lamp" },
      ],
      together: [
        { id: "both", name: "Saturday", lists: ["home", "shop"], date: 3 },
      ],
      plans: [],
      templates: [],
    },
    timeline: { saves, versions, starts: {}, more: false },
    copy: { shared: false, offline: false, unsent: 0, head: "j" },
  };
}

/** What the app answers a page that asks whether anything changed. */
let reach: (address: string) => Response;
const asked = vi.fn();

/** The home's, as the app has them. */
let timers: readonly Timer[];
let buttons: TodoButtons;
beforeEach(() => {
  timers = [];
  localStorage.clear();
  asked.mockClear();
  reach = () => Response.json({ state: "synced", head: "j", unsent: 0 });
  forgetTimers();
  vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
    if (address === "/api/timers" && reach(address).ok) {
      const { changes } = JSON.parse(String(init.body)) as {
        changes: TimerChange[];
      };
      timers = changes.reduce<readonly Timer[]>(withChange, timers);
      return Response.json({ now: Date.now(), timers, key: "key" });
    }
    asked(address, JSON.parse(String(init.body)));
    return reach(address);
  });
  router.push.mockClear();
  router.refresh.mockClear();
  buttons = new Proxy({} as TodoButtons, {
    get: (made: Record<string, unknown>, name: string) =>
      (made[name] ??= vi.fn(async () => ({ ok: true, id: "new" }))),
  });
});
afterEach(cleanup);

const show = (what: { list: string } | { together: string }) =>
  render(
    <TodoScreen data={example()} owner="Maya" show={what} buttons={buttons} />,
  );
const titles = () =>
  screen.queryAllByTestId("todo").map((row) => row.textContent);
const strip = () => screen.getByRole("slider", { name: "Go back in time" });
const goTo = (place: number) =>
  fireEvent.change(strip(), { target: { value: String(place) } });

describe("what a todo carries", () => {
  const today = dayHere();
  const laundry: WithId<Todo> = {
    id: "laundry",
    title: "Laundry",
    done: false,
    list: "home",
    position: 2,
    timers: [
      { id: "", name: "Washer", minutes: 1 },
      { id: "2", name: "Dryer", minutes: 55 },
    ],
    deadline: today,
    repeat: "++1w",
    tags: ["chores"],
    priority: "A",
  };
  const data = (): TodoData => {
    const data = example();
    return {
      ...data,
      now: { ...data.now, todos: [...data.now.todos, laundry] },
    };
  };
  const showHome = () =>
    render(
      <TodoScreen
        data={data()}
        owner="Maya"
        show={{ list: "home" }}
        buttons={buttons}
      />,
    );
  const press = (name: string | RegExp) =>
    act(async () => fireEvent.click(screen.getByRole("button", { name })));

  it("shows on its row, and a tag shows only its own", async () => {
    showHome();
    expect(titles()[1]).toContain("Due today");
    expect(titles()[1]).toContain("every week");
    await press("#chores");
    expect(titles()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Add a todo"), {
      target: { value: "Fold it tomorrow 20m" },
    });
    expect(screen.getByTestId("quick")).toHaveTextContent(/On tomorrow/);
    expect(screen.getByTestId("quick")).toHaveTextContent(/Timer 20m/);
    /* A tap on what it understood keeps it as words. */
    await press(/^On tomorrow/);
    await press("Add");
    expect(buttons.addTodo).toHaveBeenCalledWith(
      "home",
      "Fold it tomorrow",
      expect.any(String),
      expect.objectContaining({ tags: ["chores"] }),
    );
  });

  it("one that repeats stays, at its next date, and says so", async () => {
    showHome();
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: "Laundry" })),
    );
    expect(buttons.doneFor).toHaveBeenCalledWith("laundry", today, today);
    expect(buttons.setDone).not.toHaveBeenCalled();
    expect(screen.getByText(/“Laundry” is done\. Next: /)).toBeInTheDocument();
  });

  it("offers the dryer when the washer rings", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      showHome();
      await press(/^Start Washer/);
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      expect(screen.getByTestId("ringing")).toHaveTextContent(
        "Washer (Laundry)",
      );
      await press(/^Start Dryer, 55m/);
      expect(screen.queryByTestId("ringing")).toBeNull();
      expect(screen.getByRole("timer")).toHaveTextContent(/^5[45]:\d\d$/);
      expect(
        screen.getByRole("button", { name: /^Timer of Dryer \(Laundry\)/ }),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is changed on its own page, and only what changed is sent", async () => {
    showHome();
    await press(/^Fix the lamp/);
    expect(screen.queryByLabelText("Deadline, the day")).toBeNull();
    await press("Deadline");
    fireEvent.change(screen.getByLabelText("Deadline, the day"), {
      target: { value: "2027-01-09" },
    });
    await press("Tags");
    fireEvent.change(screen.getByLabelText("Add a tag"), {
      target: { value: "repairs, Light" },
    });
    await press("Save");
    expect(buttons.editTodo).toHaveBeenCalledWith("lamp", {
      title: "Fix the lamp",
      note: "",
      deadline: "2027-01-09",
      tags: ["repairs", "light"],
    });
  });

  it("takes along what was answered on an alert away from home", async () => {
    const answers = new Map([
      [
        "/lamp",
        { at: START, change: { name: "setDone", args: ["lamp", true] } },
      ],
    ]);
    vi.stubGlobal("caches", {
      has: async (name: string) => name === "due-answers",
      open: async () => ({
        keys: async () => [...answers.keys()],
        match: async (key: string) => Response.json(answers.get(key)),
        delete: async (key: string) => answers.delete(key),
      }),
    });
    try {
      await act(async () => showHome());
      await vi.waitFor(() =>
        expect(asked).toHaveBeenCalledWith("/api/change", {
          at: START,
          change: { name: "setDone", args: ["lamp", true] },
        }),
      );
      expect(answers.size).toBe(0);
    } finally {
      vi.stubGlobal("caches", undefined);
    }
  });

  it("is on the agenda of every list", async () => {
    render(<AgendaScreen data={data()} owner="Maya" buttons={buttons} />);
    const day = screen.getByRole("region", { name: /^Today, / });
    expect(within(day).getByTestId("todo")).toHaveTextContent("Home");
    /* The rest has no date. */
    expect(titles()).toHaveLength(1);
  });
});

describe("templates and timers", () => {
  const laundry = (): TodoData => {
    const data = example();
    const template = { list: "home", date: 1 };
    return {
      ...data,
      now: {
        ...data.now,
        todos: [
          ...data.now.todos,
          {
            id: "dryer",
            title: "Dryer",
            done: true,
            list: "home",
            minutes: 55,
            position: 2,
          },
        ],
        templates: [
          { ...template, id: "t1", title: "Washer", minutes: 75 },
          { ...template, id: "t2", title: "Dryer", minutes: 55 },
        ],
      },
    };
  };
  const home = () =>
    render(
      <HomeScreen
        data={laundry()}
        owner="Maya"
        heading="Todo"
        buttons={buttons}
      />,
    );
  const press = (name: string | RegExp) =>
    act(async () => fireEvent.click(screen.getByRole("button", { name })));

  it("one tap puts it on its list and starts its timer", async () => {
    home();
    await press(/^Start Washer/);
    expect(buttons.addTodo).toHaveBeenCalledWith(
      "home",
      "Washer",
      expect.stringMatching(/^[0-9a-z]{26}$/),
      { minutes: 75 },
    );
    expect(screen.getByRole("link", { name: /^Washer/ })).toHaveTextContent(
      /^Washer1:1[45]:\d\d$/,
    );
  });

  it("the same todo is done again, not added twice", async () => {
    home();
    await press(/^Start Dryer/);
    expect(buttons.addTodo).not.toHaveBeenCalled();
    expect(buttons.setDone).toHaveBeenCalledWith("dryer", false);
    /* It runs, so there is nothing more to start. */
    expect(screen.queryByRole("button", { name: /^Start Dryer/ })).toBeNull();
    expect(screen.getByRole("link", { name: /^Dryer/ })).toHaveAttribute(
      "href",
      "/list/home",
    );
  });

  it("offers a washer and a dryer to whoever has none", async () => {
    render(
      <HomeScreen
        data={example()}
        owner="Maya"
        heading="Todo"
        buttons={buttons}
      />,
    );
    await press("Washer, 1h 15m");
    expect(screen.getByLabelText("What to do")).toHaveValue("Washer");
    fireEvent.change(screen.getByLabelText("minutes"), {
      target: { value: "20" },
    });
    await press("Save");
    expect(buttons.saveTemplate).toHaveBeenCalledWith(
      { title: "Washer", list: "shop", minutes: 80 },
      undefined,
    );
  });

  it("rings until it is stopped, and ticking the todo ends it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(
        <TodoScreen
          data={laundry()}
          owner="Maya"
          show={{ list: "home" }}
          buttons={buttons}
        />,
      );
      const lamp = { id: "lamp", label: "Fix the lamp", url: "/list/home" };
      act(() => startTimer(lamp, 60));
      expect(screen.getByRole("timer")).toHaveTextContent(/^(1:00|0:59)$/);
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      const ringing = screen.getByTestId("ringing");
      expect(ringing).toHaveTextContent("Fix the lamp");
      await press("+5 min, Fix the lamp");
      expect(screen.queryByTestId("ringing")).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000));
      await press("Stop, Fix the lamp");
      expect(screen.queryByTestId("ringing")).toBeNull();
      expect(screen.getByRole("timer")).toHaveTextContent(/^Rang /);
      await act(async () =>
        fireEvent.click(screen.getByRole("checkbox", { name: "Fix the lamp" })),
      );
      expect(buttons.setDone).toHaveBeenCalledWith("lamp", true);
      expect(screen.queryByRole("timer")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so when only this page will ring", async () => {
    reach = () => Response.error();
    home();
    await press(/^Start Washer/);
    expect(
      await screen.findByText(/“Washer” rings only while the app is open here/),
    ).toBeVisible();
  });
});

describe("one list", () => {
  it("shows what is on it now, and ticks at once", async () => {
    show({ list: "shop" });
    expect(titles()).toEqual(["MilkMaya"]);
    const box = screen.getByRole("checkbox", { name: "Milk" });
    expect(box).toBeChecked();
    await act(async () => fireEvent.click(box));
    expect(buttons.setDone).toHaveBeenCalledWith("milk", false);
  });

  it("goes back in time, where nothing can be ticked", () => {
    show({ list: "shop" });
    /* Only its own saves: the list, two todos, two apart, and the join. */
    expect(strip()).toHaveAttribute("max", "5");
    goTo(2);
    expect(titles()).toEqual(["MilkPut back", "JamDeleted sincePut back"]);
    expect(screen.getByRole("checkbox", { name: "Milk" })).toBeDisabled();
    expect(screen.getByTestId("moment")).toHaveTextContent("Maya added “Jam”");
    expect(screen.queryByLabelText("Add a todo")).toBeNull();
    goTo(0);
    expect(screen.getByText("Nothing on it then.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back to now" }));
    expect(titles()).toEqual(["MilkMaya"]);
  });

  it("puts a deleted todo back as it was then", async () => {
    show({ list: "shop" });
    goTo(2);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Put back “Jam”" })),
    );
    expect(buttons.putBackTodo).toHaveBeenCalledWith("jam", "s2");
    expect(strip()).toHaveValue("5");
  });

  it("shows either copy while they were apart", () => {
    show({ list: "shop" });
    goTo(4);
    const pick = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { name: "Leo’s copy" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(titles()).toEqual(["MilkPut back"]);
    pick("Maya’s copy");
    expect(titles()).toEqual([
      expect.stringContaining("MilkMaya"),
      expect.stringContaining("Jam"),
    ]);
  });

  it("plays it all, and stops at now", () => {
    vi.useFakeTimers();
    try {
      show({ list: "shop" });
      fireEvent.click(screen.getByRole("button", { name: "Play it all" }));
      expect(strip()).toHaveValue("0");
      for (let step = 0; step < 6; step++) {
        act(() => void vi.advanceTimersByTime(700));
      }
      expect(strip()).toHaveValue("5");
      expect(screen.getByRole("button", { name: "Play it all" })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a todo's whole life", async () => {
    show({ list: "shop" });
    fireEvent.click(screen.getByRole("button", { name: "Milk" }));
    const sheet = within(screen.getByRole("dialog", { name: "Milk" }));
    const life = within(sheet.getByTestId("life")).getAllByRole("listitem");
    expect(life[0]).toHaveTextContent("Maya ticked “Milk”");
    expect(life[1]).toHaveTextContent("Maya added “Milk”");
    await act(async () =>
      fireEvent.click(
        within(life[1]).getByRole("button", { name: "Put back" }),
      ),
    );
    expect(buttons.putBackTodo).toHaveBeenCalledWith("milk", "s1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("adds a todo, and gives the words back when that fails", async () => {
    show({ list: "shop" });
    vi.mocked(buttons.addTodo).mockResolvedValueOnce({ error: "Not now." });
    const field = screen.getByLabelText("Add a todo");
    fireEvent.change(field, { target: { value: "Bread" } });
    await act(async () => fireEvent.submit(field.closest("form")!));
    expect(buttons.addTodo).toHaveBeenCalledWith(
      "shop",
      "Bread",
      expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{26}$/),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Not now.");
    expect(field).toHaveValue("Bread");
  });
});

describe("several lists together", () => {
  it("keeps each todo on its own list, with one history of both", async () => {
    show({ together: "both" });
    expect(
      within(screen.getByRole("region", { name: "Home" })).getByRole(
        "checkbox",
        { name: "Fix the lamp" },
      ),
    ).toBeVisible();
    expect(titles()).toHaveLength(2);
    expect(strip()).toHaveAttribute("max", "7");
    fireEvent.change(screen.getByLabelText("Which list to add to"), {
      target: { value: "shop" },
    });
    const field = screen.getByLabelText("Add a todo");
    fireEvent.change(field, { target: { value: "Bread" } });
    await act(async () => fireEvent.submit(field.closest("form")!));
    expect(buttons.addTodo).toHaveBeenCalledWith(
      "shop",
      "Bread",
      expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{26}$/),
    );
  });
});

describe("the front page", () => {
  it("sees two lists together, once two are picked", async () => {
    render(
      <HomeScreen
        data={example()}
        owner="Maya"
        heading="Todo"
        buttons={buttons}
      />,
    );
    expect(screen.getByRole("link", { name: /^Shop/ })).toHaveTextContent(
      "1 of 1 done",
    );
    fireEvent.click(screen.getByRole("button", { name: "See lists together" }));
    const sheet = within(screen.getByRole("dialog"));
    fireEvent.change(sheet.getByLabelText("Name"), {
      target: { value: "Catch up" },
    });
    const go = sheet.getByRole("button", { name: "See them together" });
    fireEvent.click(sheet.getByRole("checkbox", { name: "Home" }));
    expect(go).toBeDisabled();
    fireEvent.click(sheet.getByRole("checkbox", { name: "Shop" }));
    await act(async () => fireEvent.click(go));
    expect(buttons.createTogether).toHaveBeenCalledWith("Catch up", [
      "home",
      "shop",
    ]);
    expect(router.push).toHaveBeenCalledWith("/together/new");
  });
});

describe("a list from another app", () => {
  it("says what it will do, and does it on a tap", async () => {
    window.location.hash = "#t=Shop&a=Dairy&i=Milk&i=Butter&n=2";
    render(<BringScreen now={example().now} buttons={buttons} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Shop");
    expect(screen.getByText("Butter")).toBeVisible();
    expect(screen.getByText("Ticked here already")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Untick the 1/ }));
    vi.mocked(buttons.bringList).mockResolvedValueOnce({
      ok: true,
      id: "/list/shop",
    });
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Bring it up to date" }),
      ),
    );
    expect(buttons.bringList).toHaveBeenCalledWith(
      {
        title: "Shop",
        sections: [{ name: "Dairy", lines: ["Milk", "Butter"] }],
      },
      true,
    );
    expect(router.replace).toHaveBeenCalledWith("/list/shop");
  });

  it("says so when there is no list in the link", () => {
    window.location.hash = "";
    render(<BringScreen now={example().now} buttons={buttons} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "No list in this link",
    );
  });
});

describe("out of reach", () => {
  const down = () => new Response("", { status: 502 });
  const settle = () => act(async () => {});

  it("keeps a tick on the device, and sends it once the app answers", async () => {
    reach = down;
    const { rerender } = show({ list: "shop" });
    await settle();
    expect(screen.getByTestId("copy-bar")).toHaveTextContent("Out of reach");
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: "Milk" })),
    );
    expect(buttons.setDone).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "Milk" })).not.toBeChecked();
    expect(screen.getByTestId("copy-bar")).toHaveTextContent(
      "1 change waits on this device",
    );

    reach = (address) =>
      Response.json(address === "/api/change" ? { ok: true } : { head: "k" });
    asked.mockClear();
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(asked.mock.calls[0]).toEqual([
      "/api/change",
      {
        at: expect.any(Number),
        change: { name: "setDone", args: ["milk", false] },
      },
    ]);
    /* It shows as it was made until the page has been read again. */
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "Milk" })).not.toBeChecked();
    const data = example();
    data.now.todos[0].done = false;
    rerender(
      <TodoScreen
        data={data}
        owner="Maya"
        show={{ list: "shop" }}
        buttons={buttons}
      />,
    );
    await settle();
    expect(localStorage.getItem("todo-waiting")).toBeNull();
    expect(screen.queryByTestId("copy-bar")).toBeNull();
  });

  it("holds a change the app never answered", async () => {
    show({ list: "shop" });
    await settle();
    vi.mocked(buttons.setDone).mockRejectedValueOnce(new TypeError("fetch"));
    reach = down;
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: "Milk" })),
    );
    expect(screen.getByRole("checkbox", { name: "Milk" })).not.toBeChecked();
    expect(localStorage.getItem("todo-waiting")).toContain("setDone");
  });

  it("says why when one can't be made after all", async () => {
    localStorage.setItem(
      "todo-waiting",
      JSON.stringify([
        { id: "1", at: 1, name: "setDone", args: ["gone", true] },
      ]),
    );
    reach = (address) =>
      Response.json(
        address === "/api/change"
          ? { error: "It was deleted meanwhile." }
          : { head: "j" },
      );
    show({ list: "shop" });
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("deleted meanwhile");
    expect(localStorage.getItem("todo-waiting")).toBeNull();
  });
});

describe("what if", () => {
  /** Milk renamed, the lamp taken off, and a new one. */
  const planning = () => {
    const data = example();
    data.now.plans = [
      {
        id: "rain",
        name: "If it rains",
        of: "together/both",
        date: 4,
        todos: {
          milk: { title: "Oat milk" },
          lamp: { gone: true },
          tea: { title: "Tea", list: "shop", done: false, position: 9 },
        },
      },
    ];
    return data;
  };
  const plan = () =>
    render(<PlanScreen data={planning()} id="rain" buttons={buttons} />);

  it("starts from the list's own sheet, and is found on the list", async () => {
    const { unmount } = show({ list: "shop" });
    fireEvent.click(screen.getByRole("button", { name: "Change “Shop”" }));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: /try a plan/ })),
    );
    expect(buttons.startPlan).toHaveBeenCalledWith("list/shop");
    expect(router.push).toHaveBeenCalledWith("/plan/new");
    unmount();
    render(
      <TodoScreen
        data={planning()}
        owner="Maya"
        show={{ together: "both" }}
        buttons={buttons}
      />,
    );
    expect(screen.getByRole("link", { name: "If it rains" })).toHaveAttribute(
      "href",
      "/plan/rain",
    );
    /* The list itself is as it was. */
    expect(titles()).toEqual(["Fix the lamp", "MilkMaya"]);
  });

  it("shows the lists as they would be, and what is different", async () => {
    plan();
    expect(titles()).toEqual([
      "Fix the lampComes offPut back",
      "Oat milkWas “Milk”Put back",
      "TeaNew",
    ]);
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: "Tea" })),
    );
    expect(buttons.changePlan).toHaveBeenLastCalledWith("rain", {
      name: "setDone",
      args: ["tea", true],
    });
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Put back “Fix the lamp”" }),
      ),
    );
    expect(buttons.changePlan).toHaveBeenLastCalledWith("rain", {
      name: "leaveTodo",
      args: ["lamp"],
    });
    expect(buttons.setDone).not.toHaveBeenCalled();
  });

  it("puts the picked changes on the lists", async () => {
    plan();
    fireEvent.click(screen.getByRole("button", { name: "Use this plan" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Fix the lamp/ }));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Use 2 changes" })),
    );
    expect(buttons.takePlan).toHaveBeenCalledWith("rain", ["milk", "tea"]);
    expect(router.replace).toHaveBeenCalledWith("/together/both");
  });
});
