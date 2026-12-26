/*
 * A shared shopping list, on the phone it was sent to: `/list` on the public
 * site (`common/components/SharedList/page.ts` is the page around it).
 *
 * Hand-written and on its own, as the guests' menu is, so it opens fast on a
 * weak signal in a store. The list is in the link, after the `#`
 * (`common/util/listLink.ts` writes it; `test/listLink.test.ts` holds this
 * reader to that one). It asks for nothing and sends nothing: ticks are kept in
 * this browser, under the list they belong to.
 *
 * Everything shown is set as text, never as HTML, since anyone can write a
 * link. Kept to what a phone from 2018 runs.
 */
(function () {
  "use strict";

  var TITLE_LIMIT = 80;
  var AISLE_LIMIT = 80;
  var LINE_LIMIT = 200;
  var LINES_LIMIT = 200;
  /* A list is bought in a day or two; its ticks go after a month. */
  var KEEP_MS = 30 * 24 * 60 * 60 * 1000;
  var PREFIX = "shared-list:";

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

  function readList(hash) {
    var title = "";
    var sections = [];
    var section = null;
    var count = 0;
    var said = -1;
    hash
      .replace(/^#/, "")
      .split("&")
      .forEach(function (part) {
        var at = part.indexOf("=");
        var key = part.slice(0, Math.max(at, 0));
        var value = part.slice(at + 1);
        var line;
        if (key === "t") title = tidy(decode(value), TITLE_LIMIT);
        else if (key === "n") said = Number(value) || 0;
        else if (key === "a") {
          section = { name: tidy(decode(value), AISLE_LIMIT), lines: [] };
          sections.push(section);
        } else if (key === "i") {
          line = tidy(decode(value), LINE_LIMIT);
          if (!line || count >= LINES_LIMIT) return;
          if (!section) {
            section = { name: "", lines: [] };
            sections.push(section);
          }
          section.lines.push(line);
          count += 1;
        }
      });
    return {
      title: title,
      sections: sections.filter(function (each) {
        return each.lines.length > 0;
      }),
      count: count,
      missing: Math.max(0, (said < 0 ? count + 1 : said) - count),
    };
  }

  // --- the ticks --------------------------------------------------------------

  var key = "";
  var ticks = {};

  /** A short name for this very list, so another's ticks are never its. */
  function nameOf(hash) {
    var a = 5381;
    var b = 52711;
    for (var i = 0; i < hash.length; i++) {
      a = (a * 33) ^ hash.charCodeAt(i);
      b = (b * 31) ^ hash.charCodeAt(i);
    }
    return PREFIX + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  function readTicks() {
    try {
      var kept = JSON.parse(localStorage.getItem(key) || "null");
      return kept && kept.ticks && typeof kept.ticks === "object"
        ? kept.ticks
        : {};
    } catch {
      return {};
    }
  }

  function keepTicks() {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ at: Date.now(), ticks: ticks }),
      );
    } catch {
      /* Kept for as long as the page is open, then. */
    }
  }

  /** Old lists' ticks go, so a phone sent one a week isn't left with them. */
  function forgetOld() {
    try {
      var names = [];
      for (var i = 0; i < localStorage.length; i++) {
        var name = localStorage.key(i);
        if (name && name.indexOf(PREFIX) === 0 && name !== key)
          names.push(name);
      }
      names.forEach(function (name) {
        var at = 0;
        try {
          at = Number(JSON.parse(localStorage.getItem(name) || "{}").at) || 0;
        } catch {
          /* Not something this page wrote: it goes. */
        }
        if (Date.now() - at > KEEP_MS) localStorage.removeItem(name);
      });
    } catch {
      /* No storage here. */
    }
  }

  // --- the page ---------------------------------------------------------------

  function make(tag, content) {
    var element = document.createElement(tag);
    if (content) element.textContent = content;
    return element;
  }

  function say(list) {
    var left = list.count;
    for (var i = 0; i < list.count; i++) if (ticks[i]) left -= 1;
    byId("lead").textContent =
      left === 0
        ? "Everything is ticked."
        : left === list.count
          ? left + (left === 1 ? " thing to buy" : " things to buy")
          : left + " of " + list.count + " left";
    byId("clear").hidden = left === list.count;
  }

  function drawLine(list, line, index) {
    var item = make("li");
    var label = make("label");
    var box = make("input");
    box.type = "checkbox";
    box.checked = Boolean(ticks[index]);
    box.addEventListener("change", function () {
      if (box.checked) ticks[index] = 1;
      else delete ticks[index];
      keepTicks();
      say(list);
    });
    label.appendChild(box);
    label.appendChild(make("span", line));
    item.appendChild(label);
    return item;
  }

  function open() {
    var list = readList(location.hash);
    var at = 0;
    var body = byId("list");
    var short = byId("short");
    key = nameOf(location.hash);
    ticks = readTicks();
    forgetOld();
    byId("title").textContent = list.title || "Shopping list";
    document.title = list.title || "Shopping list";
    body.textContent = "";
    byId("foot").hidden = list.count === 0;
    short.hidden = list.count === 0 || list.missing === 0;
    if (list.count === 0) {
      byId("lead").textContent =
        "There is nothing on this link. Ask for it to be sent again.";
      byId("clear").hidden = true;
      return;
    }
    short.textContent =
      "The end of this link was cut off, so the list may be missing lines. Ask for it to be sent again, or as text.";
    list.sections.forEach(function (section) {
      var lines = make("ul");
      if (section.name) {
        body.appendChild(make("h2", section.name));
        lines.setAttribute("aria-label", section.name);
      } else lines.setAttribute("aria-label", "To buy");
      section.lines.forEach(function (line) {
        lines.appendChild(drawLine(list, line, at));
        at += 1;
      });
      body.appendChild(lines);
    });
    say(list);
  }

  byId("clear").addEventListener("click", function () {
    ticks = {};
    keepTicks();
    open();
    /* The button is gone with the ticks: focus goes to the first line. */
    var first = document.querySelector("#list input");
    if (first) first.focus();
  });
  window.addEventListener("hashchange", open);
  /* The same list open twice on this phone. */
  window.addEventListener("storage", function (event) {
    if (event.key === key) open();
  });
  open();
})();
