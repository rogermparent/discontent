/*
 * The guests' drinks menu, on the guest's phone: `/menu` on the public site
 * (`common/components/GuestMenu/page.ts` is the page around it).
 *
 * Hand-written and on its own, as `sw.js` is, so a phone at a party loads a
 * few kilobytes and none of the app. The menu is in the link, after the `#`
 * (`common/util/menuLink.ts` writes it; `test/guestMenu.test.ts` holds this
 * reader to that one). It asks this site for the drinks named there and for
 * nothing else, and it sends nothing anywhere: what a guest picks stays in
 * their browser until they show it or send it themselves.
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

  function byId(id) {
    return document.getElementById(id);
  }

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

  function readDrink(asked) {
    var bare = {
      slug: asked.slug,
      name: asked.name || wordsOf(asked.slug),
      contents: [],
      glass: "",
      zeroProof: false,
    };
    var options = {};
    if (typeof AbortController === "function") {
      var controller = new AbortController();
      setTimeout(function () {
        controller.abort();
      }, WAIT_MS);
      options.signal = controller.signal;
    }
    return fetch(
      "/menu/drink/" + encodeURIComponent(asked.slug) + ".json",
      options,
    )
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (drink) {
        if (!drink || !text(drink.name)) return bare;
        return {
          slug: asked.slug,
          name: drink.name,
          contents: Array.isArray(drink.in) ? drink.in.map(text) : [],
          glass: text(drink.glass),
          zeroProof: drink.zeroProof === true,
          photo: drink.photo,
        };
      })
      .catch(function () {
        /* No signal, or a page that isn't the drink: its name still shows. */
        return bare;
      });
  }

  // --- the picks --------------------------------------------------------------

  var picks = {};
  var shown = [];

  function keepPicks() {
    try {
      sessionStorage.setItem(
        "menu-picks" + location.hash,
        JSON.stringify(picks),
      );
    } catch {
      /* Kept for as long as the page is open, then. */
    }
  }

  function readPicks() {
    try {
      var kept = JSON.parse(
        sessionStorage.getItem("menu-picks" + location.hash) || "{}",
      );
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
      count === 1 ? "Show my drink" : "Show my " + count + " drinks";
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

  function open() {
    var menu = readMenu(location.hash);
    var turn = ++opened;
    byId("title").textContent = menu.title || "Drinks";
    document.title = menu.title || "Drinks";
    showOrder(false);
    if (menu.drinks.length === 0 && !menu.also) {
      byId("lead").textContent =
        "There are no drinks on this link. Ask your host to show you the code again.";
      return;
    }
    Promise.all(menu.drinks.map(readDrink)).then(function (drinks) {
      if (turn !== opened) return;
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
        drinks.length > 0
          ? "Pick what you’d like, then show your host."
          : "Ask your host for any of these.";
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
      byId("send").textContent = navigator.share
        ? "Send it to your host"
        : "Copy it for your host";
      window.scrollTo(0, 0);
      byId("order-title").focus();
    } else if (was) {
      byId("show").focus();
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
  byId("send").addEventListener("click", send);
  window.addEventListener("popstate", function (event) {
    showOrder(Boolean(event.state && event.state.order) && total() > 0);
  });
  window.addEventListener("hashchange", open);
  open();
})();
