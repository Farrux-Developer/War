/*! Pacific War deck runtime. No dependencies. window.PacificWar */
(function () {
  "use strict";

  var FIRST_YEAR = 1941;
  var YEARS = 5;                       // axis runs 1941 to the end of 1945
  var SPAN = YEARS * 12;               // in months
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SVG_NS = "http://www.w3.org/2000/svg";

  /* ---------- dates ---------- */

  // "1941-12" or "1941-12-07" -> {months, t, label}
  function parseDate(text) {
    var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(text || "");
    if (!m) return null;
    var year = +m[1], month = +m[2] - 1, day = m[3] ? +m[3] : 0;
    var length = new Date(year, month + 1, 0).getDate();
    var months = (year - FIRST_YEAR) * 12 + month + (day ? (day - 1) / length : 0);
    return {
      months: months,
      t: clamp(months / SPAN, 0, 1),
      label: (day ? day + " " : "") + MONTHS[month] + " " + year
    };
  }

  function monthLabel(months) {
    var whole = Math.max(0, Math.floor(months));
    return MONTHS[whole % 12] + " " + (FIRST_YEAR + Math.floor(whole / 12));
  }

  /* ---------- helpers ---------- */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // y for a given x on a CSS cubic-bezier curve
  function bezier(x1, y1, x2, y2) {
    function at(a, b, s) { return 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s; }
    return function (x) {
      var lo = 0, hi = 1, s = x;
      for (var i = 0; i < 24; i++) {
        s = (lo + hi) / 2;
        if (at(x1, x2, s) < x) lo = s; else hi = s;
      }
      return at(y1, y2, s);
    };
  }
  var easeCine = bezier(0.22, 1, 0.36, 1);

  // "900ms" or "0.9s" -> milliseconds
  function ms(value) {
    var n = parseFloat(value);
    if (isNaN(n)) return 0;
    return /ms\s*$/.test(value) ? n : n * 1000;
  }

  function el(tag, className, parent) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }

  /* ---------- deck ---------- */

  function Deck(root, options) {
    var self = this;
    this.root = root;
    this.options = options || {};
    this.slides = Array.prototype.filter.call(root.children, function (c) {
      return c.classList.contains("pw-slide");
    });
    this.index = -1;
    this.timers = {};
    this.shownMonths = 0;
    this.fullPage = root.classList.contains("pw-deck--full");
    this.useHash = this.options.hash !== undefined ? this.options.hash : this.fullPage;
    this.playing = false;
    this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    this.dates = [];
    var previous = null;
    this.slides.forEach(function (slide, i) {
      var date = parseDate(slide.getAttribute("data-date")) || previous;
      previous = date;
      self.dates.push(date);
      var seconds = parseFloat(slide.getAttribute("data-duration"));
      if (seconds > 0) slide.style.setProperty("--pw-slide-duration", seconds + "s");
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-roledescription", "slide");
      slide.setAttribute("aria-label", (i + 1) + " of " + self.slides.length);
    });

    this.buildChrome();
    this.buildRouteHeads();
    this.bind();

    root.classList.add("pw-deck--ready");
    void root.offsetWidth;             // commit hidden state so the opening dissolve plays
    var start = this.options.start || 0;
    if (this.useHash) start = this.indexFromHash(start);
    this.go(start, { initial: true });
    if (this.options.autoplay || root.hasAttribute("data-pw-autoplay")) this.play();
  }

  Deck.prototype.reduced = function () {
    return this.motionQuery.matches || this.root.getAttribute("data-pw-motion") === "off";
  };

  Deck.prototype.buildChrome = function () {
    var root = this.root, self = this;
    if (!root.hasAttribute("tabindex")) root.setAttribute("tabindex", "0");


    var timeline = el("div", "pw-timeline", root);
    timeline.setAttribute("aria-hidden", "true");
    var axis = el("div", "pw-timeline__axis", timeline);
    el("span", "pw-timeline__ticks", axis);
    el("span", "pw-timeline__end", axis);
    this.years = [];
    for (var y = 0; y < YEARS; y++) {
      var year = el("span", "pw-timeline__year", axis);
      year.textContent = FIRST_YEAR + y;
      year.style.setProperty("--pw-at", y / YEARS);
      this.years.push(year);
    }
    el("span", "pw-timeline__elapsed", axis);
    this.marks = this.dates.map(function (date, i) {
      if (!date || !self.slides[i].hasAttribute("data-date")) return null;
      var mark = el("span", "pw-timeline__mark", axis);
      mark.style.setProperty("--pw-at", date.t);
      return mark;
    });
    var cursor = el("span", "pw-timeline__cursor", axis);
    this.readout = el("span", "pw-timeline__readout", cursor);
    this.timeline = timeline;

    var progress = el("div", "pw-progress", root);
    progress.setAttribute("aria-hidden", "true");
    el("div", "pw-progress__bar", progress);

    if (this.options.controls !== false) {
      var controls = el("div", "pw-controls", root);
      [["Previous slide", "M15 5l-7 7 7 7", -1], ["Next slide", "M9 5l7 7-7 7", 1]].forEach(function (spec) {
        var button = el("button", "pw-btn", controls);
        button.type = "button";
        button.setAttribute("aria-label", spec[0]);
        var svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        var path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", spec[1]);
        svg.appendChild(path);
        button.appendChild(svg);
        button.addEventListener("click", function () { self.go(self.index + spec[2]); });
      });
    }

    this.live = el("div", "pw-live", root);
    this.live.setAttribute("aria-live", "polite");
  };

  // An arrowhead that rides the leading edge of every .pw-route[data-head]
  Deck.prototype.buildRouteHeads = function () {
    this.root.querySelectorAll(".pw-route[data-head]").forEach(function (route) {
      var head = document.createElementNS(SVG_NS, "path");
      var axis = route.classList.contains("pw-route--axis");
      head.setAttribute("class", "pw-route-head" + (axis ? " pw-route-head--axis" : ""));
      head.setAttribute("d", "M-9,-8 L9,0 L-9,8 L-4,0 Z");
      head.setAttribute("aria-hidden", "true");
      head.style.offsetPath = 'path("' + route.getAttribute("d") + '")';
      ["--pw-delay", "--pw-dur"].forEach(function (name) {
        var value = route.style.getPropertyValue(name);
        if (value) head.style.setProperty(name, value);
      });
      route.parentNode.insertBefore(head, route.nextSibling);
    });
  };

  Deck.prototype.bind = function () {
    var self = this, root = this.root;
    var keyTarget = this.fullPage ? document : root;

    keyTarget.addEventListener("keydown", function (e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target;
      if (t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
      if ((e.key === " " || e.key === "Enter") && t.closest && t.closest("button, a")) return;
      var handled = true;
      switch (e.key) {
        case "ArrowRight": case "ArrowDown": case "PageDown": self.next(); break;
        case " ": if (e.shiftKey) self.prev(); else self.next(); break;
        case "ArrowLeft": case "ArrowUp": case "PageUp": case "Backspace": self.prev(); break;
        case "Home": self.go(0); break;
        case "End": self.go(self.slides.length - 1); break;
        case "r": case "R": self.replay(); break;
        case "a": case "A": if (self.playing) self.pause(); else self.play(); break;
        case "f": case "F": self.fullscreen(); break;
        default: handled = false;
      }
      if (handled) e.preventDefault();
    });

    var touch = null, ignoreClickUntil = 0;
    root.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") touch = { x: e.clientX, y: e.clientY };
    });
    root.addEventListener("pointerup", function (e) {
      if (!touch || e.pointerType !== "touch") return;
      var dx = e.clientX - touch.x, dy = e.clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
        ignoreClickUntil = Date.now() + 400;
        if (dx < 0) self.next(); else self.prev();
      }
    });
    root.addEventListener("click", function (e) {
      if (self.options.click === false || Date.now() < ignoreClickUntil) return;
      if (e.target.closest(".pw-controls, a, button, input, label, [data-pw-noadvance]")) return;
      if (window.getSelection && String(window.getSelection())) return;
      if (e.shiftKey) self.prev(); else self.next();
    });

    var frame = 0;
    var finePointer = window.matchMedia("(pointer: fine)");
    root.addEventListener("pointermove", function (e) {
      root.classList.add("pw-deck--awake");
      clearTimeout(self.timers.awake);
      self.timers.awake = setTimeout(function () { root.classList.remove("pw-deck--awake"); }, 2400);
      if (self.reduced() || !finePointer.matches || frame) return;
      var x = e.clientX, y = e.clientY;
      frame = requestAnimationFrame(function () {
        frame = 0;
        var box = root.getBoundingClientRect();
        root.style.setProperty("--pw-mx", clamp((x - box.left) / box.width * 2 - 1, -1, 1).toFixed(3));
        root.style.setProperty("--pw-my", clamp((y - box.top) / box.height * 2 - 1, -1, 1).toFixed(3));
      });
    });
    root.addEventListener("pointerleave", function () {
      root.style.setProperty("--pw-mx", 0);
      root.style.setProperty("--pw-my", 0);
    });

    if (this.useHash) {
      window.addEventListener("hashchange", function () {
        var i = self.indexFromHash(self.index);
        if (i !== self.index) self.go(i);
      });
    }

    document.addEventListener("visibilitychange", function () {
      if (self.playing) { if (document.hidden) clearTimeout(self.timers.auto); else self.schedule(); }
    });

    // Charts can name a tighter viewBox for compact stages (phones either way up).
    // The condition mirrors the compact container query in the stylesheet.
    var charts = root.querySelectorAll("svg[data-pw-compact-viewbox]");
    if (charts.length && window.ResizeObserver) {
      new ResizeObserver(function () {
        var compact = root.clientHeight >= root.clientWidth || root.clientHeight <= 520;
        charts.forEach(function (svg) {
          if (!svg.dataset.pwViewbox) svg.dataset.pwViewbox = svg.getAttribute("viewBox");
          svg.setAttribute("viewBox", compact ? svg.dataset.pwCompactViewbox : svg.dataset.pwViewbox);
        });
      }).observe(root);
    }
  };

  Deck.prototype.indexFromHash = function (fallback) {
    var m = /^#(\d+)$/.exec(window.location.hash);
    return m ? clamp(+m[1] - 1, 0, this.slides.length - 1) : fallback;
  };

  Deck.prototype.go = function (target, opts) {
    var self = this;
    var index = clamp(Math.round(target), 0, this.slides.length - 1);
    if (index === this.index || !this.slides.length) return this.index;
    var previous = this.slides[this.index];
    var slide = this.slides[index];
    this.root.style.setProperty("--pw-dir", index > this.index ? 1 : -1);

    clearTimeout(this.timers.leave);
    this.slides.forEach(function (s) {
      if (s !== previous) s.classList.remove("is-active", "is-leaving");
    });
    if (previous) {
      previous.classList.remove("is-active");
      previous.classList.add("is-leaving");
    }
    void slide.offsetWidth;            // restart from the hidden state
    slide.classList.add("is-active");
    this.index = index;

    this.slides.forEach(function (s, i) {
      s.inert = i !== index;
      s.setAttribute("aria-hidden", i !== index ? "true" : "false");
    });

    var duration = ms(getComputedStyle(slide).transitionDuration.split(",")[0]);
    if (previous) this.retire(previous, slide, duration);

    this.root.style.setProperty("--pw-progress", (index + 1) / this.slides.length);
    this.moveTimeline(index, opts && opts.initial, duration);

    var title = slide.querySelector(".pw-title");
    this.live.textContent = (index + 1) + " of " + this.slides.length +
      (title ? ": " + title.textContent.replace(/\s+/g, " ").trim() : "");

    if (this.useHash && !(opts && opts.initial)) {
      try { window.history.replaceState(null, "", "#" + (index + 1)); } catch (err) { /* sandboxed frame */ }
    }
    if (this.playing) this.schedule();

    this.root.dispatchEvent(new CustomEvent("pw:slidechange", {
      bubbles: true,
      detail: { index: index, slide: slide, date: this.dates[index] ? this.dates[index].label : null }
    }));
    return index;
  };

  // The outgoing slide stays underneath until the incoming dissolve has really
  // finished: a clock alone would drop it too early on a slow machine.
  Deck.prototype.retire = function (previous, incoming, duration) {
    var self = this;
    function done() {
      if (self.slides[self.index] === incoming) previous.classList.remove("is-leaving");
    }
    var fade = incoming.getAnimations && incoming.getAnimations().filter(function (a) {
      return a.transitionProperty === "opacity";
    })[0];
    if (fade) fade.finished.then(done, function () {});   // cancelled: a newer go() cleans up
    else this.timers.leave = setTimeout(done, duration + 60);
  };

  Deck.prototype.moveTimeline = function (index, initial, duration) {
    var self = this;
    var date = this.dates[index] || parseDate(FIRST_YEAR + "-01");
    var from = initial ? date.months : this.shownMonths;
    var to = date.months;

    this.marks.forEach(function (mark, i) {
      if (mark) mark.classList.toggle("is-past", self.dates[i].months <= to);
    });
    var currentYear = clamp(Math.floor(to / 12), 0, YEARS - 1);
    this.years.forEach(function (node, i) { node.classList.toggle("is-current", i === currentYear); });

    cancelAnimationFrame(this.timers.timeline);
    function show(months, done) {
      self.shownMonths = months;
      self.timeline.style.setProperty("--pw-t", clamp(months / SPAN, 0, 1));
      self.readout.textContent = done ? date.label : monthLabel(months);
    }
    if (initial || this.reduced() || from === to || duration <= 0) { show(to, true); return; }

    var began = null;
    this.timers.timeline = requestAnimationFrame(function step(now) {
      if (began === null) began = now;
      var p = clamp((now - began) / duration, 0, 1);
      show(from + (to - from) * easeCine(p), p === 1);
      if (p < 1) self.timers.timeline = requestAnimationFrame(step);
    });
  };

  Deck.prototype.next = function () { return this.go(this.index + 1); };
  Deck.prototype.prev = function () { return this.go(this.index - 1); };

  Deck.prototype.replay = function () {
    var slide = this.slides[this.index];
    slide.classList.add("is-replaying");
    void slide.offsetWidth;
    slide.classList.remove("is-replaying");
  };

  Deck.prototype.play = function () { this.playing = true; this.schedule(); };
  Deck.prototype.pause = function () { this.playing = false; clearTimeout(this.timers.auto); };
  Deck.prototype.schedule = function () {
    var self = this;
    clearTimeout(this.timers.auto);
    if (this.index >= this.slides.length - 1) { this.playing = false; return; }
    var seconds = parseFloat(this.slides[this.index].getAttribute("data-duration")) || 12;
    this.timers.auto = setTimeout(function () { self.next(); }, seconds * 1000);
  };

  Deck.prototype.fullscreen = function () {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (this.root.requestFullscreen) this.root.requestFullscreen().catch(function () {});
  };

  /* ---------- public ---------- */

  var decks = [];

  function init(root, options) {
    for (var i = 0; i < decks.length; i++) if (decks[i].root === root) return decks[i];
    var deck = new Deck(root, options);
    decks.push(deck);
    return deck;
  }

  function initAll() {
    document.querySelectorAll(".pw-deck:not([data-pw-manual])").forEach(function (root) { init(root); });
    return decks;
  }

  window.PacificWar = { init: init, initAll: initAll, decks: decks, parseDate: parseDate };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAll);
  else initAll();
})();
