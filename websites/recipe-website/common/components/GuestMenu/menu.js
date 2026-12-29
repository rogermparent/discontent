/*
 * The guests' drinks menu, on the guest's phone: `/menu` on the public site,
 * and the bar at home (`page.ts` is the page around it, for both).
 *
 * Hand-written and on its own, as `sw.js` is, so a phone at a party loads a
 * few kilobytes and none of the app.
 *
 * On the public site the menu is in the link, after the `#`
 * (`common/util/menuLink.ts` writes it; `test/guestMenu.test.ts` holds this
 * reader to that one). It asks that site for the drinks named there and for
 * nothing else, and it sends nothing anywhere: what a guest picks stays in
 * their browser until they show it or send it themselves.
 *
 * At the bar (`data-bar` on the page; `editor/controller/bar/`) the host's
 * own machine has the menu, takes the order and says when it is ready.
 *
 * Everything shown is set as text, never as HTML, since anyone can write a
 * link. Kept to what a phone from 2018 runs.
 */
(function () {
  "use strict";

  var DRINK_LIMIT = 30;
  var TITLE_LIMIT = 60;
  var ALSO_LIMIT = 140;
  var NAME_LIMIT = 80;
  var MOST = 20;
  var WAIT_MS = 10000;
  var SLUG = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i;
  /** How often a guest's phone asks after an order in line. */
  var ASK_MS = 4000;

  function byId(id) {
    return document.getElementById(id);
  }

  /** At the bar: the address everything is asked of, `/<its code>`. */
  var BAR = byId("menu").hasAttribute("data-bar")
    ? location.pathname.replace(/\/+$/, "")
    : "";

  // --- the link ---------------------------------------------------------------

  function decode(text) {
    try {
      return decodeURIComponent(text.replace(/\+/g, " "));
    } catch {
      return "";
    }
  }

  function tidy(text, limit) {
    return text.replace(/\s+/g, " ").trim().slice(0, limit).trim();
  }

  function readMenu(hash) {
    var menu = { title: "", also: "", drinks: [] };
    var seen = {};
    hash
      .replace(/^#/, "")
      .split("&")
      .forEach(function (part) {
        var at = part.indexOf("=");
        var key = part.slice(0, Math.max(at, 0));
        var value = part.slice(at + 1);
        if (key === "t") menu.title = tidy(decode(value), TITLE_LIMIT);
        else if (key === "a") menu.also = tidy(decode(value), ALSO_LIMIT);
        else if (key === "d") {
          value
            .replace(/%3A/gi, ":")
            .split(",")
            .forEach(function (each) {
              var colon = each.indexOf(":");
              var slug = decode(colon < 0 ? each : each.slice(0, colon));
              var name =
                colon < 0
                  ? ""
                  : tidy(decode(each.slice(colon + 1)), NAME_LIMIT);
              if (!SLUG.test(slug) || seen["." + slug]) return;
              if (menu.drinks.length >= DRINK_LIMIT) return;
              seen["." + slug] = true;
              menu.drinks.push({ slug: slug, name: name });
            });
        }
      });
    return menu;
  }

  // --- the drinks -------------------------------------------------------------

  /** "my-new-drink" as words, for a drink this site has nothing about. */
  function wordsOf(slug) {
    var words = slug.replace(/[-_.]+/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  function text(value) {
    return typeof value === "string" ? value : "";
  }

  /** A request that gives up in the end. */
  function ask(address, options) {
    options = options || {};
    if (typeof AbortController === "function") {
      var controller = new AbortController();
      setTimeout(function () {
        controller.abort();
      }, WAIT_MS);
      options.signal = controller.signal;
    }
    return fetch(address, options);
  }

  function drinkOf(slug, drink) {
    return {
      slug: slug,
      name: drink.name,
      contents: Array.isArray(drink.in) ? drink.in.map(text) : [],
      glass: text(drink.glass),
      zeroProof: drink.zeroProof === true,
      photo: drink.photo,
    };
  }

  function readDrink(asked) {
    var bare = {
      slug: asked.slug,
      name: asked.name || wordsOf(asked.slug),
      contents: [],
      glass: "",
      zeroProof: false,
    };
    return ask("/menu/drink/" + encodeURIComponent(asked.slug) + ".json")
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (drink) {
        if (!drink || !text(drink.name)) return bare;
        return drinkOf(asked.slug, drink);
      })
      .catch(function () {
        /* No signal, or a page that isn't the drink: its name still shows. */
        return bare;
      });
  }

  // --- the picks --------------------------------------------------------------

  var picks = {};
  var shown = [];

  var picksKey = function () {
    return "menu-picks" + (BAR || location.hash);
  };

  function keepPicks() {
    try {
      sessionStorage.setItem(picksKey(), JSON.stringify(picks));
    } catch {
      /* Kept for as long as the page is open, then. */
    }
  }

  function readPicks() {
    try {
      var kept = JSON.parse(sessionStorage.getItem(picksKey()) || "{}");
      return kept && typeof kept === "object" ? kept : {};
    } catch {
      return {};
    }
  }

  function countOf(slug) {
    var count = picks[slug];
    return typeof count === "number" && count > 0 ? Math.min(count, MOST) : 0;
  }

  function total() {
    return shown.reduce(function (sum, drink) {
      return sum + countOf(drink.slug);
    }, 0);
  }

  // --- the page ---------------------------------------------------------------

  function make(tag, className, content) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (content) element.textContent = content;
    return element;
  }

  function button(label, name, onClick) {
    var element = make("button", "", label);
    element.type = "button";
    if (name) element.setAttribute("aria-label", name);
    element.addEventListener("click", onClick);
    return element;
  }

  function drawBar() {
    var count = total();
    byId("bar").hidden = count === 0;
    byId("show").textContent =
      (BAR ? "Order my " : "Show my ") +
      (count === 1 ? "drink" : count + " drinks");
  }

  /** "I'd like this", or − 1 + once it is picked. */
  function drawCount(box, drink, focus) {
    var count = countOf(drink.slug);
    box.textContent = "";
    function set(next, then) {
      picks[drink.slug] = Math.max(0, Math.min(MOST, next));
      keepPicks();
      drawBar();
      drawCount(box, drink, then);
    }
    var add;
    var less;
    if (count === 0) {
      add = button(
        "I’d like this",
        "I’d like this: " + drink.name,
        function () {
          set(1, "more");
        },
      );
      add.className = "add";
      box.appendChild(add);
    } else {
      less = button("−", "One less " + drink.name, function () {
        set(count - 1, count === 1 ? "more" : "less");
      });
      add = button("+", "One more " + drink.name, function () {
        set(count + 1, "more");
      });
      add.disabled = count >= MOST;
      box.appendChild(less);
      var output = make("output", "", String(count));
      output.setAttribute("aria-label", count + " picked");
      box.appendChild(output);
      box.appendChild(add);
    }
    /* The button pressed was drawn again: focus goes with it. */
    if (focus) (focus === "less" && less ? less : add).focus();
  }

  function drawDrink(drink) {
    var item = make("li", "drink");
    item.setAttribute("data-slug", drink.slug);
    if (drink.zeroProof) item.setAttribute("data-zero", "");
    /* Only this site's own photos (the page's policy would refuse others). */
    if (drink.photo && /^\/image\//.test(text(drink.photo.src))) {
      var photo = make("img", "photo");
      photo.alt = "";
      photo.width = 80;
      photo.height = 80;
      photo.decoding = "async";
      photo.loading = "lazy";
      photo.addEventListener("error", function () {
        photo.remove();
      });
      if (text(drink.photo.srcSet)) photo.srcset = drink.photo.srcSet;
      photo.src = drink.photo.src;
      item.appendChild(photo);
    }
    var about = make("div", "about");
    about.appendChild(make("h2", "name", drink.name));
    if (drink.zeroProof) about.appendChild(make("p", "zero", "Zero-proof"));
    if (drink.contents.length > 0) {
      var line = drink.contents.join(", ");
      about.appendChild(
        make("p", "in", line.charAt(0).toUpperCase() + line.slice(1)),
      );
    } else {
      about.appendChild(make("p", "in glass", "Ask what’s in it"));
    }
    if (drink.glass) {
      about.appendChild(
        make(
          "p",
          "glass",
          "In " + (/^[aeiou]/i.test(drink.glass) ? "an " : "a ") + drink.glass,
        ),
      );
    }
    var box = make("div", "count");
    drawCount(box, drink);
    about.appendChild(box);
    item.appendChild(about);
    return item;
  }

  function filter(only) {
    byId("zero").setAttribute("aria-pressed", String(only));
    Array.prototype.forEach.call(
      document.querySelectorAll("#drinks .drink"),
      function (item) {
        item.hidden = only && !item.hasAttribute("data-zero");
      },
    );
  }

  var opened = 0;
  var title = "Drinks";

  function drawTitle(menu) {
    byId("title").textContent = menu.title || "Drinks";
    title = menu.title || "Drinks";
    document.title = title;
  }

  function drawMenu(menu, drinks) {
    shown = drinks;
    picks = readPicks();
    var list = byId("drinks");
    list.textContent = "";
    drinks.forEach(function (drink) {
      list.appendChild(drawDrink(drink));
    });
    var zero = drinks.filter(function (drink) {
      return drink.zeroProof;
    }).length;
    byId("zero").hidden = zero === 0 || zero === drinks.length;
    filter(false);
    byId("lead").textContent =
      drinks.length === 0
        ? "Ask your host for any of these."
        : BAR
          ? "Pick what you’d like and send it to the bar."
          : "Pick what you’d like, then show your host.";
    var also = byId("also");
    also.hidden = !menu.also;
    also.textContent = "";
    if (menu.also) {
      also.appendChild(
        make("b", "", drinks.length > 0 ? "Also on offer" : "On offer"),
      );
      also.appendChild(document.createTextNode(menu.also));
    }
    byId("care").hidden = drinks.length === 0;
    drawBar();
  }

  function open() {
    var menu = readMenu(location.hash);
    var turn = ++opened;
    drawTitle(menu);
    showOrder(false);
    if (menu.drinks.length === 0 && !menu.also) {
      byId("lead").textContent =
        "There are no drinks on this link. Ask your host to show you the code again.";
      return;
    }
    Promise.all(menu.drinks.map(readDrink)).then(function (drinks) {
      if (turn === opened) drawMenu(menu, drinks);
    });
  }

  // --- the order --------------------------------------------------------------

  function chosen() {
    return shown.filter(function (drink) {
      return countOf(drink.slug) > 0;
    });
  }

  function orderText() {
    var who = tidy(byId("who").value, 40);
    return [who ? who + " would like:" : "I’d like:"]
      .concat(
        chosen().map(function (drink) {
          return countOf(drink.slug) + " × " + drink.name;
        }),
      )
      .join("\n");
  }

  function showOrder(on) {
    var was = !byId("order").hidden;
    byId("menu").hidden = on;
    byId("order").hidden = !on;
    if (on) {
      var list = byId("order-list");
      list.textContent = "";
      chosen().forEach(function (drink) {
        var item = make("li");
        item.appendChild(make("b", "", countOf(drink.slug) + " ×"));
        item.appendChild(make("span", "", drink.name));
        list.appendChild(item);
      });
      byId("said").textContent = "";
      byId("send").textContent = BAR
        ? "Send it to the bar"
        : navigator.share
          ? "Send it to your host"
          : "Copy it for your host";
      window.scrollTo(0, 0);
      byId("order-title").focus();
    } else if (was) {
      /* Nothing left to order: the top, where the order's place shows. */
      (byId("bar").hidden ? byId("title") : byId("show")).focus();
    }
  }

  function send() {
    var message = orderText();
    var said = byId("said");
    if (navigator.share) {
      navigator.share({ text: message }).catch(function (error) {
        /* Closing the share sheet is no failure. */
        if (error && error.name === "AbortError") return;
        said.textContent = "That didn’t send. Show this screen instead.";
      });
      return;
    }
    if (!navigator.clipboard) {
      said.textContent = "Show this screen to your host.";
      return;
    }
    navigator.clipboard.writeText(message).then(
      function () {
        said.textContent = "Copied. Paste it in a message to your host.";
      },
      function () {
        said.textContent = "Show this screen to your host.";
      },
    );
  }

  // --- at the bar -------------------------------------------------------------

  /** This phone's orders: `{ id, words, sent }`, oldest first. */
  var mine = [];
  /** What the bar last said of each, by id. */
  var said = {};
  var barMenu = "";
  var closed = false;
  var misses = 0;
  var asking;

  function kept(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key) || "";
      localStorage.setItem(key, value);
    } catch {
      /* Private browsing: for as long as the page is open, then. */
    }
    return "";
  }

  function keepMine() {
    kept("bar-orders" + BAR, JSON.stringify(mine));
  }

  function news(words) {
    byId("news").hidden = !words;
    byId("news").textContent = words;
  }

  function shut() {
    closed = true;
    clearTimeout(asking);
    byId("drinks").textContent = "";
    byId("mine").textContent = "";
    shown = [];
    ["zero", "also", "care"].forEach(function (id) {
      byId(id).hidden = true;
    });
    drawBar();
    if (!byId("order").hidden) history.back();
    news("");
    byId("lead").textContent =
      "The bar has closed. If it hasn’t, ask your host for the new code.";
  }

  /** The menu as it is now: the host may take a drink off as it runs out. */
  function readBarMenu() {
    return ask(BAR + "/menu").then(function (response) {
      if (response.status === 404) return shut();
      if (!response.ok) throw new Error("menu");
      return response.text().then(function (words) {
        if (words === barMenu) return;
        var menu = JSON.parse(words);
        barMenu = words;
        drawTitle(menu);
        drawMenu(
          menu,
          menu.drinks.map(function (drink) {
            return drinkOf(drink.slug, drink);
          }),
        );
      });
    });
  }

  function openBar() {
    try {
      mine = JSON.parse(kept("bar-orders" + BAR) || "[]");
    } catch {
      mine = [];
    }
    byId("who").value = kept("bar-who");
    readBarMenu().catch(function () {
      byId("lead").textContent =
        "Can’t reach the bar. Join the house Wi-Fi, then open the code again.";
    });
    askAfter();
    document.addEventListener("visibilitychange", function () {
      if (document.hidden || closed) return;
      askAfter();
      /* Not while they are looking at what they picked. */
      if (byId("order").hidden) readBarMenu().catch(function () {});
    });
  }

  function itemWords(items) {
    return items
      .map(function (item) {
        return item.count + " × " + item.name;
      })
      .join(", ");
  }

  function forget(id) {
    mine = mine.filter(function (order) {
      return order.id !== id;
    });
    keepMine();
    drawMine();
    byId("title").focus();
  }

  var drawn = "";

  function drawMine() {
    var rows = mine
      .map(function (order) {
        var told = said[order.id];
        if (!told) return null;
        /* Never reached the bar, so it was never there to take off. */
        if (told.state === "gone" && !order.sent) return null;
        return { order: order, told: told };
      })
      .filter(Boolean);
    var state = JSON.stringify(rows);
    if (state === drawn) return;
    drawn = state;
    var list = byId("mine");
    list.textContent = "";
    var ready = 0;
    rows.forEach(function (row) {
      var item = make("li", row.told.state);
      var ahead = row.told.ahead;
      if (row.told.state === "ready") ready++;
      item.appendChild(
        make(
          "b",
          "",
          row.told.state === "ready"
            ? "Ready! Come and get it"
            : row.told.state === "gone"
              ? "Taken off the list. Ask your host"
              : ahead === 0
                ? "You’re next"
                : ahead === 1
                  ? "1 order ahead of you"
                  : ahead + " orders ahead of you",
        ),
      );
      item.appendChild(make("span", "", row.order.words));
      if (row.told.state !== "waiting") {
        var ok = button("OK", "OK, clear " + row.order.words, function () {
          forget(row.order.id);
        });
        ok.className = "pill";
        item.appendChild(ok);
      }
      list.appendChild(item);
    });
    document.title = (ready > 0 ? "Ready! " : "") + title;
  }

  /** Asks how this phone's orders stand, and again while one waits. */
  function askAfter() {
    clearTimeout(asking);
    if (closed || mine.length === 0) return;
    var ids = mine.map(function (order) {
      return order.id;
    });
    ask(BAR + "/orders?ids=" + ids.join(","))
      .then(function (response) {
        if (response.status === 404) return shut();
        if (!response.ok) throw new Error("orders");
        return response.json().then(function (answer) {
          if (misses > 1) news("");
          misses = 0;
          answer.orders.forEach(function (told) {
            var was = said[told.id];
            said[told.id] = told;
            if (told.state === "ready" && was && was.state === "waiting") {
              if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
            }
          });
          /* One that reached the bar though its answer never came back. */
          mine.forEach(function (order) {
            var told = said[order.id];
            if (told && told.state !== "gone") order.sent = true;
          });
          keepMine();
          drawMine();
        });
      })
      .catch(function () {
        misses++;
        if (misses > 1) {
          news("Can’t reach the bar just now. Are you on the house Wi-Fi?");
        }
      })
      .then(function () {
        var waits = mine.some(function (order) {
          return !said[order.id] || said[order.id].state === "waiting";
        });
        clearTimeout(asking);
        if (waits && !closed) asking = setTimeout(askAfter, ASK_MS);
      });
  }

  function newId() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.prototype.map
      .call(bytes, function (byte) {
        return (byte < 16 ? "0" : "") + byte.toString(16);
      })
      .join("");
  }

  /** The order being sent. The same one tried again keeps its id, so a lost
   * answer never makes it two. */
  var trying = { words: "", id: "" };
  var sending = false;

  function sendToBar() {
    if (sending) return;
    var items = chosen().map(function (drink) {
      return {
        slug: drink.slug,
        name: drink.name,
        count: countOf(drink.slug),
      };
    });
    var who = tidy(byId("who").value, 40);
    var body = { who: who, items: items };
    if (trying.words !== JSON.stringify(body)) {
      trying = { words: JSON.stringify(body), id: newId() };
      mine.push({ id: trying.id, words: itemWords(items), sent: false });
      keepMine();
    }
    var id = trying.id;
    sending = true;
    byId("send").disabled = true;
    byId("said").textContent = "Sending…";
    kept("bar-who", who);
    ask(BAR + "/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: id,
        who: who,
        items: items.map(function (item) {
          return { slug: item.slug, count: item.count };
        }),
      }),
    })
      .then(function (response) {
        if (response.status === 404) return shut();
        return response.json().then(function (answer) {
          if (response.ok) return sentToBar(id);
          trying = { words: "", id: "" };
          mine = mine.filter(function (order) {
            return order.id !== id;
          });
          keepMine();
          if (response.status !== 409) {
            byId("said").textContent =
              text(answer.error) ||
              "The bar couldn’t take that. Ask your host.";
            return;
          }
          history.back();
          return readBarMenu().then(function () {
            news("Sorry, that’s just run out. Here’s what’s left.");
          });
        });
      })
      .catch(function () {
        byId("said").textContent =
          "That didn’t reach the bar. Are you on the house Wi-Fi? Try again.";
      })
      .then(function () {
        sending = false;
        byId("send").disabled = false;
      });
  }

  function sentToBar(id) {
    trying = { words: "", id: "" };
    mine.forEach(function (order) {
      if (order.id === id) order.sent = true;
    });
    keepMine();
    picks = {};
    keepPicks();
    drawMenu(JSON.parse(barMenu), shown);
    news("");
    history.back();
    window.scrollTo(0, 0);
    askAfter();
  }

  byId("zero").addEventListener("click", function () {
    filter(byId("zero").getAttribute("aria-pressed") !== "true");
  });
  byId("show").addEventListener("click", function () {
    /* The phone's Back goes back to the menu, not off the page. */
    history.pushState({ order: true }, "");
    showOrder(true);
  });
  byId("back").addEventListener("click", function () {
    history.back();
  });
  byId("send").addEventListener("click", BAR ? sendToBar : send);
  window.addEventListener("popstate", function (event) {
    showOrder(Boolean(event.state && event.state.order) && total() > 0);
  });
  if (BAR) {
    openBar();
  } else {
    window.addEventListener("hashchange", open);
    open();
  }
})();
