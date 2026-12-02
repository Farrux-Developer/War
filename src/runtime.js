/* ===========================================================================
   THE PACIFIC WAR · browser runtime
   Wires reveal.js 6, GSAP + ScrollTrigger and Lenis to the deck.

   Two views share one set of slides:
   · PRESENT  reveal.js shows one slide at a time. A hidden scroll proxy (#pw-proxy)
              holds a "playhead": slide i owns the scroll range [i·H, (i+1)·H].
              The playhead drifts through that range while the slide is on screen,
              so the very same ScrollTrigger scrubs that react to a wheel in the
              scroll view run on their own for the auto-playing TV show.
   · SCROLL   reveal.js scroll view (RR). The stage itself scrolls, smoothed by Lenis.
   =========================================================================== */

/** reveal.js settings. autoSlide is 0: transitions are driven by createAutoSlide(). */
const REVEAL_CONFIG = {
  embedded: true,                 // the deck lives inside #stage, not in <body>
  width: '100%', height: '100%', margin: 0, minScale: 1, maxScale: 1, center: false,
  controls: false, progress: false, slideNumber: false, hash: false, history: false,
  keyboard: false, touch: false, mouseWheel: false,       // input is handled below
  fragments: false, help: false, overview: false, pause: false, jumpToSlide: false,
  previewLinks: false, showNotes: false, hideInactiveCursor: false, autoAnimate: false,
  autoSlide: 0,                   // own setTimeout, see createAutoSlide()
  loop: false,                    // looping is done by the auto-slide controller
  transition: 'fade', transitionSpeed: 'slow', backgroundTransition: 'fade',
  viewDistance: 3, mobileViewDistance: 3,
  scrollSnap: false, scrollProgress: false, scrollLayout: 'full', scrollActivationWidth: null,
  plugins: [],
};

/** Route lines are hidden at this dash offset. 1 would be exactly the path length, which can leave a dot under a round cap. */
const ROUTE_HIDDEN = 1.02;
/** Share of the route timeline in which the line draws; the rest leaves room for the last marker's ping. */
const ROUTE_SPAN = 0.9;
/** Marker position (fraction of route length) → scrub progress of the route timeline. */
function routeProgress(at) { return (at + ROUTE_HIDDEN - 1) / ROUTE_HIDDEN; }

function boot() {
  const win = window;
  const doc = document;
  const html = doc.documentElement;
  const $ = function (sel, root) { return (root || doc).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); };
  const clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
  const params = new URLSearchParams(win.location.search);

  const H = 1000;                                    // virtual px per slide in the scroll proxy
  const hasReveal = typeof win.Reveal !== 'undefined';
  const hasGsap = typeof win.gsap !== 'undefined' && typeof win.ScrollTrigger !== 'undefined';
  const hasLenis = typeof win.Lenis !== 'undefined';

  if (!hasReveal) { html.classList.add('pw-failed'); return; }

  /* ---------------------------------------------------------------- environment */
  const motionQuery = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = !hasGsap || (params.get('motion') !== 'full' && !!(motionQuery && motionQuery.matches));
  const ua = win.navigator.userAgent || '';
  const lite = params.has('lite')
    ? params.get('lite') !== '0'
    : /SMART-TV|SmartTV|Tizen|Web0S|WebOS|HbbTV|NetCast|BRAVIA|AppleTV|CrKey|GoogleTV|Android TV|Roku|VIDAA|Hisense|AFT[A-Z]/i.test(ua) ||
      (win.navigator.hardwareConcurrency || 8) <= 2 || (win.navigator.deviceMemory || 8) <= 2;
  if (lite) html.classList.add('lite');
  // CSS scroll-driven animations: named scroll timelines on the proxy and on the stage
  const sda = !!(win.CSS && win.CSS.supports && win.CSS.supports('animation-timeline', '--x') && win.CSS.supports('timeline-scope', '--x'));
  if (sda) html.classList.add('sda');

  /* -------------------------------------------------------------------- elements */
  const stage = $('#stage');
  const proxy = $('#pw-proxy');
  const proxyInner = $('#pw-proxy-inner');
  const ui = {
    brandN: $('#pw-brand-n'),
    modeBtns: $$('.pw-modes button'),
    btnPause: $('#pw-btn-pause'), btnScroll: $('#pw-btn-scroll'), btnFull: $('#pw-btn-full'), btnHelp: $('#pw-btn-help'),
    paused: $('#pw-paused'), toast: $('#pw-toast'), live: $('#pw-live'),
    voice: $('#pw-voice'), voiceText: $('#pw-voice-text'), voiceLang: $('#pw-voice-lang'),
    help: $('#pw-help'),
    tlFill: $('.pw-tl__fill'), tlTicks: $$('.pw-tl__tick'), tlHits: $$('.pw-tl__hit'), tlYears: $$('.pw-tl__years span'),
    topFill: $('#pw-topbar i'), timeFill: $('#pw-timebar i'),
  };
  // `section` matters: reveal.js clones every slide into a `.slide-background` div and copies the slide's classes onto it,
  // so a bare `.pw-slide` would also match those 12 empty clones (and they come first in the DOM).
  const slideEls = function () { return $$('section.pw-slide', stage); };
  const N = slideEls().length;
  const TITLES = slideEls().map(function (s) { return s.getAttribute('data-title') || ''; });

  /* ----------------------------------------------------------------------- state */
  const state = {
    view: 'present',       // present | scroll
    mode: 'auto',          // auto | manual | voice
    index: 0,
    durMode: 'map',        // map = SLIDE_DURATIONS | words = autoDurationsFromWords | uniform = 8 s
    helpOpen: false,
    frozenS: 0,            // how far into the slide the scene was when the pause began
    busy: false,
  };
  const smartParam = params.get('smart');
  if (smartParam === '0') state.durMode = 'uniform';
  else if (smartParam === 'words') state.durMode = 'words';

  const uniformMs = parseFloat(params.get('auto')) > 0 ? parseFloat(params.get('auto')) * 1000 : DEFAULT_MS;
  const wordMs = autoDurationsFromWords(slideEls().map(function (s) { return $('.pw-speech', s).textContent; }));
  function durations() {
    if (state.durMode === 'words') return wordMs;
    if (state.durMode === 'uniform') return Array.apply(null, { length: N }).map(function () { return uniformMs; });
    return Array.apply(null, { length: N }).map(function (_, i) { return SLIDE_DURATIONS[i] > 0 ? SLIDE_DURATIONS[i] : uniformMs; });
  }

  /* --------------------------------------------------------------------- small UI */
  let toastTimer = 0;
  function toast(message, ms) {
    ui.toast.textContent = message;
    ui.toast.classList.add('on');
    win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(function () { ui.toast.classList.remove('on'); }, ms || 2600);
  }

  /** Thin gold bar at the bottom: fills left to right during exactly one slide (transform + linear transition). */
  const timebar = {
    el: ui.timeFill,
    reset: function () {
      this.el.style.transition = 'none';
      this.el.style.transform = 'scaleX(0)';
      void this.el.offsetWidth;                         // commit the reset before the next transition starts
    },
    run: function (ms) {
      this.reset();
      this.el.style.transition = 'transform ' + ms + 'ms linear';
      this.el.style.transform = 'scaleX(1)';
    },
    freeze: function (elapsed, ms) {
      this.el.style.transition = 'none';
      this.el.style.transform = 'scaleX(' + clamp(elapsed / ms, 0, 1) + ')';
    },
  };

  function setPausedUi(on) {
    ui.paused.classList.toggle('on', on);
    html.classList.toggle('is-paused', on);
    ui.btnPause.setAttribute('aria-pressed', String(on));
  }

  /* ----------------------------------------------------------- DOM preparation */
  function splitWords(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (child) {
      if (child.nodeType !== 3) return;
      const frag = doc.createDocumentFragment();
      child.textContent.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(doc.createTextNode(' ')); return; }
        const mask = doc.createElement('span');
        mask.className = 'pw-w';
        const inner = doc.createElement('span');
        inner.className = 'pw-w__i';
        inner.textContent = part;
        mask.appendChild(inner);
        frag.appendChild(mask);
      });
      node.replaceChild(frag, child);
    });
  }

  function prepareDom() {
    $$('.pw-title', stage).forEach(splitWords);                 // staggered title: one mask per word
    $$('.pw-fig__n', stage).forEach(function (n) {              // CSS reserves the final width so counting never jitters
      n.setAttribute('data-final', n.textContent);
    });
    $$('.pwm-mark', stage).forEach(function (mark) {            // a ring that pings when the route reaches the marker
      const ring = $('.pwm-ring', mark);
      if (!ring) return;
      const ping = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ping.setAttribute('class', 'pwm-ping');
      ping.setAttribute('r', ring.getAttribute('r'));
      ping.setAttribute('stroke-width', ring.getAttribute('stroke-width'));
      mark.insertBefore(ping, ring);
    });
  }

  function restoreCounters() {
    $$('.pw-fig__n', stage).forEach(function (n) {
      const final = n.getAttribute('data-final');
      if (final !== null && n.textContent !== final) n.textContent = final;
    });
  }

  /* ------------------------------------------------------- compositing budget */
  /** will-change only on the current slide and its neighbours, so a TV never holds 12 slides of GPU layers. */
  function setHot(i) {
    slideEls().forEach(function (s, k) { s.classList.toggle('is-hot', Math.abs(k - i) <= 1); });
  }

  /* -------------------------------------------------------------------- timeline */
  let lastDone = -1;
  function paintTimeline(p) {
    const done = clamp(Math.floor(p * N + 0.0001), 0, N);
    if (!sda && ui.topFill) ui.topFill.style.transform = 'scaleX(' + clamp(p, 0, 1) + ')';
    if (done === lastDone) return;
    lastDone = done;
    ui.tlTicks.forEach(function (t, k) { t.classList.toggle('is-done', k < done); });
    ui.tlYears.forEach(function (y, k) { y.classList.toggle('is-on', p >= k / (ui.tlYears.length - 1) - 0.0001); });
  }

  function updateUi(i) {
    ui.brandN.textContent = String(i + 1);
    ui.tlHits.forEach(function (h, k) {
      h.classList.toggle('is-current', k === i);
      if (k === i) h.setAttribute('aria-current', 'step'); else h.removeAttribute('aria-current');
    });
    ui.live.textContent = (i + 1) + ' of ' + N + ': ' + TITLES[i];
    doc.title = 'The Pacific War · ' + TITLES[i] + ' (' + (i + 1) + '/' + N + ')';
  }

  /* ------------------------------------------------- playhead: Lenis on the proxy */
  let lenis = null;
  let glideTween = null;

  function makeLenis(kind) {
    if (!hasLenis) return null;
    const opts = kind === 'present'
      ? {   // a pure animator: the proxy is never touched by wheel or touch
          wrapper: proxy, content: proxyInner, eventsTarget: proxy, autoRaf: false,
          smoothWheel: false, syncTouch: false, virtualScroll: function () { return false; },
        }
      : {   // silky wheel navigation in the scroll view
          wrapper: stage, content: stage, eventsTarget: stage, autoRaf: false,
          smoothWheel: true, syncTouch: false, lerp: 0.085, wheelMultiplier: 1,
        };
    const instance = new win.Lenis(opts);
    if (hasGsap) instance.on('scroll', win.ScrollTrigger.update);   // 8 · Lenis feeds ScrollTrigger
    return instance;
  }

  const playhead = {
    pos: function () { return proxy.scrollTop; },
    /** Stop a running glide where it is. stop()+start() resets Lenis's animation state in place. */
    cancel: function () {
      if (lenis) { lenis.stop(); lenis.start(); }
      if (glideTween) { glideTween.kill(); glideTween = null; }
    },
    jump: function (pos) {
      this.cancel();
      if (lenis) lenis.scrollTo(pos, { immediate: true, force: true });
      else proxy.scrollTop = pos;
      if (hasGsap) win.ScrollTrigger.update();
    },
    /** Linear drift to `pos` in `ms` milliseconds. */
    glide: function (pos, ms) {
      this.cancel();
      if (lenis) {
        lenis.scrollTo(pos, { duration: ms / 1000, easing: function (t) { return t; }, force: true, lock: false });
      } else if (hasGsap) {
        const box = { v: proxy.scrollTop };
        glideTween = win.gsap.to(box, { v: pos, duration: ms / 1000, ease: 'none', onUpdate: function () { proxy.scrollTop = box.v; } });
      }
    },
  };

  /** Ambient clock of a slide: Ken Burns, parallax and map routes keep moving in every mode. */
  const scene = {
    run: function (i, s0) {
      if (reduced || state.view !== 'present') return;
      const remaining = (1 - s0) * durations()[i];
      if (remaining > 50) playhead.glide(playheadPos(i, 1, H), remaining);
    },
    freeze: function () {
      playhead.cancel();
      return playheadFraction(state.index, playhead.pos(), H);
    },
  };

  /* -------------------------------------------------- GSAP scenes (ScrollTrigger) */
  let scenes = null;      // { ctx, reveals[], kbs[], routes[] }

  function layersOf(s) {
    const title = $('.pw-title', s);
    const words = title ? $$('.pw-w__i', title) : [];
    return {
      photo: $('.pw-photo', s), zoom: $('.pw-photo__zoom', s), imgB: $('.pw-photo__img--b', s),
      mid: $('.pw-mid', s), fg: $('.pw-fg', s),
      eyebrow: $('.pw-eyebrow', s), title: title, words: words.length ? words : (title ? [title] : []),
      rule: $('.pw-rule', s), figs: $$('.pw-fig', s), speech: $('.pw-speech', s),
      points: $$('.pw-points li', s), colls: $('.pw-colls', s),
      routes: $$('.pwm-route', s), glows: $$('.pwm-glow', s), marks: $$('.pwm-mark', s),
    };
  }

  /** Percent of the layer's own height that each layer travels across one slide. Photo slowest, text fastest. */
  const PARALLAX = {
    present: { photo: [1.2, -1.2], mid: [2.4, -2.4], fg: [4, -4] },
    scroll: { photo: [-4, 4], mid: [-2, 2], fg: [4, -4] },
  };

  function buildScenes(view) {
    const gsap = win.gsap;
    const present = view === 'present';
    const scroller = present ? proxy : stage;
    const out = { ctx: null, reveals: [], kbs: [], routes: [] };

    out.ctx = gsap.context(function () {
      slideEls().forEach(function (s, i) {
        if (reduced) return;
        const L = layersOf(s);
        const trigger = present ? null : (s.closest('.scroll-page') || s);

        // Scroll ranges. PRESENT: the slide's own zone of the playhead. SCROLL: the page crossing the screen.
        const zoneKB = present ? { scroller: scroller, start: i * H, end: (i + 1) * H }
          : { scroller: scroller, trigger: trigger, start: 'top bottom', end: 'bottom top' };
        const zoneRV = present ? { scroller: scroller, start: i * H, end: (i + 1) * H }
          : { scroller: scroller, trigger: trigger, start: 'top 65%', end: 'bottom top' };
        const zoneRT = present ? { scroller: scroller, start: i * H + 0.08 * H, end: i * H + 0.78 * H }
          : { scroller: scroller, trigger: trigger, start: 'top 75%', end: 'center 35%' };

        /* 2 · PARALLAX (photo slowest, map in the middle, text fastest) + 7 · KEN BURNS (scale 1 → 1.08) */
        const par = PARALLAX[view];
        const kb = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: Object.assign({ scrub: 1 }, zoneKB) });
        kb.fromTo(L.photo, { yPercent: par.photo[0] }, { yPercent: par.photo[1], duration: 1 }, 0);
        kb.fromTo(L.zoom, { scale: 1 }, { scale: 1.08, duration: 1 }, 0);
        if (L.mid) kb.fromTo(L.mid, { yPercent: par.mid[0] }, { yPercent: par.mid[1], duration: 1 }, 0);
        kb.fromTo(L.fg, { yPercent: par.fg[0] }, { yPercent: par.fg[1], duration: 1 }, 0);
        // the end of the war: the second plate dissolves in over the first, mid-slide
        if (L.imgB) kb.fromTo(L.imgB, { opacity: 0 }, { opacity: 1, duration: 0.22 }, 0.42);
        out.kbs[i] = kb;

        /* 3 · REVEAL ON ENTER, 5 · COUNTERS. toggleActions: play on enter, reverse on leaving backwards.
           The presentation jumps between slides, so it also restarts the reveal whenever its zone is entered. */
        const revealTrigger = Object.assign({ toggleActions: 'play none none reverse' }, zoneRV);
        if (present) {
          revealTrigger.onEnter = function (self) { self.animation.restart(); };
          revealTrigger.onEnterBack = function (self) { self.animation.restart(); };
        }
        const rv = gsap.timeline({ defaults: { ease: 'power3.out' }, scrollTrigger: revealTrigger });
        if (L.eyebrow) rv.from(L.eyebrow, { opacity: 0, y: 16, duration: 0.7 }, 0);
        if (L.words.length) rv.from(L.words, { yPercent: 140, duration: 0.95, stagger: 0.09, ease: 'power4.out' }, 0.1);
        if (L.rule) rv.from(L.rule, { scaleX: 0, transformOrigin: '0% 50%', duration: 0.9, ease: 'power2.inOut' }, 0.35);
        if (L.figs.length) rv.from(L.figs, { opacity: 0, y: 22, duration: 0.8, stagger: 0.14 }, 0.45);
        if (L.speech) rv.from(L.speech, { opacity: 0, y: 26, duration: 1.0 }, 0.65);
        if (L.points.length) rv.from(L.points, { opacity: 0, y: 28, duration: 0.8, stagger: 0.18 }, 1.0);
        if (L.colls) rv.from(L.colls, { opacity: 0, duration: 0.9 }, 1.55);
        L.figs.forEach(function (fig, k) {
          const n = $('.pw-fig__n', fig);
          if (!n) return;
          const target = parseFloat(n.getAttribute('data-count'));
          const kind = n.getAttribute('data-fmt') || 'plain';
          const pre = n.getAttribute('data-prefix') || '';
          const suf = n.getAttribute('data-suffix') || '';
          const textNode = n.firstChild && n.firstChild.nodeType === 3 ? n.firstChild : n.appendChild(doc.createTextNode(''));
          const box = { v: 0 };
          // 5 · counters count up from 0 with snap, years included
          rv.fromTo(box, { v: 0 }, {
            v: target, duration: 1.9, ease: 'power2.out', snap: { v: 1 },
            onUpdate: function () { textNode.nodeValue = pre + formatCount(box.v, kind) + suf; },
          }, 0.45 + k * 0.14);
        });
        out.reveals[i] = rv;

        /* 4 · SVG ROUTE DRAWING: stroke-dashoffset scrubbed to progress; markers light up as the line reaches them */
        if (L.routes.length || L.marks.length) {
          const rt = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: Object.assign({ scrub: 1 }, zoneRT) });
          if (L.routes.length) {   // the line is complete at ROUTE_SPAN, which leaves room for the last marker's ping
            rt.fromTo(L.routes.concat(L.glows), { strokeDashoffset: ROUTE_HIDDEN }, { strokeDashoffset: 0, duration: ROUTE_SPAN }, 0);
          }
          L.marks.forEach(function (mark) {
            const at = clamp(parseFloat(mark.getAttribute('data-at')) || 0, 0, 1);
            const p = ROUTE_SPAN * clamp(routeProgress(at), 0, 1);
            rt.fromTo(mark, { opacity: 0 }, { opacity: 1, duration: 0.05, ease: 'power1.out' }, Math.max(0, p - 0.05));
            const ping = $('.pwm-ping', mark);
            if (ping) {
              rt.fromTo(ping, { scale: 1, opacity: 0.9, transformOrigin: '50% 50%' },
                { scale: 3.2, opacity: 0, duration: 0.1, ease: 'power2.out' }, p);
            }
          });
          rt.set({}, {}, 1);       // the timeline is exactly 1 long, so progress and positions line up
          out.routes[i] = rt;
        }
      });

      /* 1 · SCRUB TIMELINE: the gold timeline fills as the deck progresses (scrub: 1) */
      if (ui.tlFill) {
        gsap.fromTo(ui.tlFill, { scaleX: 0, transformOrigin: '0% 50%' }, {
          scaleX: 1, ease: 'none',
          scrollTrigger: {
            scroller: scroller, start: 0, end: present ? N * H : 'max', scrub: 1,
            onUpdate: function (self) { paintTimeline(self.progress); },
          },
        });
      }
    });
    lastDone = -1;
    return out;
  }

  function teardown() {
    if (scenes && scenes.ctx) scenes.ctx.revert();          // kills every ScrollTrigger and clears inline styles
    scenes = null;
    restoreCounters();
    if (lenis) { lenis.destroy(); lenis = null; }
    if (glideTween) { glideTween.kill(); glideTween = null; }
  }

  /* ------------------------------------------------------------------ navigation */
  const auto = createAutoSlide({
    getDurations: durations,
    getIndex: function () { return Reveal.getIndices().h || 0; },      // the index is read from reveal.js
    advance: function () { next({ loop: true }); },
    onArm: function (i, ms) { timebar.run(ms); },
    onPause: function (elapsed, ms) { timebar.freeze(elapsed, ms); },
    onStop: function () { timebar.reset(); },
  });

  function afterSlide(i) {
    setHot(i);
    updateUi(i);
    if (!hasGsap) {                                        // no scrubbed timeline: paint the progress per slide
      ui.tlFill.style.transform = 'scaleX(' + (i + 1) / N + ')';
      paintTimeline((i + 1) / N);
    }
  }

  function goTo(k) {
    k = clamp(k, 0, N - 1);
    if (state.view === 'scroll') { scrollToSlide(k); return; }
    const again = k === state.index;
    if (scenes) {                                          // the entering slide starts from a clean scrub, no stale glide
      if (scenes.kbs[k]) scenes.kbs[k].progress(0);
      if (scenes.routes[k]) scenes.routes[k].progress(0);
    }
    Reveal.slide(k);
    state.index = Reveal.getIndices().h || 0;
    playhead.jump(playheadPos(state.index, 0, H));         // entering the slide's zone restarts its reveal
    if (again && scenes && scenes.reveals[k]) scenes.reveals[k].restart();   // same slide: no zone was entered
    afterSlide(state.index);
    if (auto.isPaused()) state.frozenS = 0;                // paused: the new slide waits at its first frame
    else scene.run(state.index, 0);
    if (state.mode === 'auto') auto.restart();             // a manual action restarts the timer from zero
  }

  function next(opts) {
    const loop = (opts && opts.loop) || state.mode === 'auto';
    if (state.index < N - 1) goTo(state.index + 1);
    else if (loop) goTo(0);
    else toast('Last slide · press Home to start over');
  }

  function prev() {
    if (state.index > 0) goTo(state.index - 1);
    else if (state.mode === 'auto') goTo(N - 1);
    else toast('First slide');
  }

  function scrollToSlide(k) {
    const page = $$('.scroll-page', stage)[k];
    if (!page) { Reveal.slide(k); return; }
    if (lenis) lenis.scrollTo(page, { duration: reduced ? 0 : 1.4, force: true });
    else Reveal.slide(k);
  }

  /* ----------------------------------------------------- view: PRESENT / SCROLL */
  function enterPresent() {
    proxyInner.style.height = (N * H + proxy.clientHeight) + 'px';
    lenis = makeLenis('present');
    scenes = hasGsap ? buildScenes('present') : null;
    state.index = Reveal.getIndices().h || 0;
    playhead.jump(playheadPos(state.index, 0, H));
    afterSlide(state.index);
    scene.run(state.index, 0);
    if (hasGsap) win.requestAnimationFrame(function () { win.ScrollTrigger.refresh(); });
  }

  function enterScroll() {
    lenis = makeLenis('scroll');
    const page = $$('.scroll-page', stage)[state.index];
    if (page) {
      if (lenis) lenis.scrollTo(page, { immediate: true, force: true });
      else stage.scrollTop = page.offsetTop;
    }
    scenes = hasGsap ? buildScenes('scroll') : null;
    afterSlide(state.index);
    if (hasGsap) win.requestAnimationFrame(function () { win.ScrollTrigger.refresh(); });
  }

  function setView(view) {
    if (state.view === view || state.busy) return;
    state.busy = true;
    try {
      const keepIndex = state.index;
      auto.stop();
      playhead.cancel();
      setPausedUi(false);
      teardown();                                          // before reveal.js rebuilds the DOM, so no stale tweens or styles survive
      state.view = view;
      html.classList.toggle('is-scrollview', view === 'scroll');
      ui.btnScroll.setAttribute('aria-pressed', String(view === 'scroll'));
      if (typeof Reveal.toggleScrollView === 'function') Reveal.toggleScrollView(view === 'scroll');
      else Reveal.configure({ view: view === 'scroll' ? 'scroll' : null });
      if (view === 'scroll') {
        state.index = keepIndex;
        enterScroll();
        toast('Scroll view · press R R to go back');
      } else {
        enterPresent();
        applyMode(state.mode, true);
      }
    } finally {
      state.busy = false;
    }
  }

  function toggleView() { setView(state.view === 'present' ? 'scroll' : 'present'); }

  /* ------------------------------------------------------------- AUTO / MANUAL / VOICE */
  function pauseAuto() {
    if (state.mode !== 'auto' || state.view !== 'present' || auto.isPaused()) return;
    auto.pause();
    state.frozenS = scene.freeze();
    setPausedUi(true);
  }

  function resumeAuto() {
    if (!auto.isPaused()) return;
    setPausedUi(false);
    auto.resume();                                         // the slide counts again from zero
    scene.run(state.index, state.frozenS);
  }

  function togglePause() {
    if (state.view === 'scroll') { setView('present'); setMode('auto', true); return; }
    if (state.mode !== 'auto') { setMode('auto'); return; }
    if (auto.isPaused()) resumeAuto(); else pauseAuto();
  }

  function applyMode(mode, quiet) {
    const wasPaused = auto.isPaused();
    state.mode = mode;
    html.classList.remove('mode-auto', 'mode-manual', 'mode-voice');
    html.classList.add('mode-' + mode);
    ui.modeBtns.forEach(function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-mode') === mode)); });
    if (mode === 'auto') {
      auto.start();
    } else {
      auto.stop();
      setPausedUi(false);
      if (wasPaused) scene.run(state.index, state.frozenS);  // the paused scene drifts on again
    }
    if (mode === 'voice') voice.start(); else voice.stop();
    if (!quiet) toast('Mode · ' + mode.toUpperCase());
    keepAwake();
  }

  function setMode(mode, quiet) {
    if (mode === 'voice' && !voice.supported) {
      toast('Voice control needs Chrome or Edge with a microphone. Using MANUAL instead.', 3600);
      mode = 'manual';
    }
    if (state.view === 'scroll') {
      state.mode = mode;                                   // setView() applies it once the presentation is back
      setView('present');
      return;
    }
    applyMode(mode, quiet);
  }

  function cycleMode() {
    const order = ['auto', 'manual', 'voice'];
    let nextMode = order[(order.indexOf(state.mode) + 1) % order.length];
    if (nextMode === 'voice' && !voice.supported) nextMode = 'auto';
    setMode(nextMode);
  }

  function cycleDurations() {
    const order = ['map', 'words', 'uniform'];
    state.durMode = order[(order.indexOf(state.durMode) + 1) % order.length];
    const label = { map: 'smart durations (per slide)', words: 'durations from word count', uniform: (uniformMs / 1000) + ' s per slide' };
    toast('Timing · ' + label[state.durMode]);
    if (state.view === 'present') {
      playhead.jump(playheadPos(state.index, 0, H));
      if (state.mode === 'auto') auto.restart();
      if (auto.isPaused()) state.frozenS = 0; else scene.run(state.index, 0);
    }
  }

  /* ------------------------------------------------- fullscreen, help, wake lock */
  function toggleFullscreen() {
    const root = doc.documentElement;
    const on = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      const result = on
        ? (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc)
        : (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
      if (result && result.catch) result.catch(function () { toast('The browser blocked fullscreen'); });
    } catch (err) {
      toast('Fullscreen is not available here');
    }
  }
  function syncFullscreenButton() {
    ui.btnFull.setAttribute('aria-pressed', String(!!(doc.fullscreenElement || doc.webkitFullscreenElement)));
  }

  function toggleHelp(force) {
    state.helpOpen = typeof force === 'boolean' ? force : !state.helpOpen;
    ui.help.classList.toggle('on', state.helpOpen);
    ui.help.setAttribute('aria-hidden', String(!state.helpOpen));
    ui.btnHelp.setAttribute('aria-pressed', String(state.helpOpen));
  }

  let wakeLock = null;
  function keepAwake() {
    const nav = win.navigator;
    if (!nav.wakeLock || wakeLock || doc.visibilityState !== 'visible') return;
    nav.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* not allowed: the screen may sleep, nothing else breaks */ });
  }

  /* ----------------------------------------------------------------------- voice */
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
  const voice = {
    supported: !!SpeechRec,
    active: false,
    lang: params.get('lang') === 'ru' ? 'ru-RU' : 'en-US',
    rec: null,
    acted: {},
    restartTimer: 0,
    start: function () {
      if (!this.supported || this.active) return;
      this.active = true;
      this.begin();
      ui.voiceLang.textContent = this.lang === 'ru-RU' ? 'RU' : 'EN';
      this.say('Listening…');
    },
    stop: function () {
      this.active = false;
      win.clearTimeout(this.restartTimer);
      if (this.rec) { try { this.rec.onend = null; this.rec.abort(); } catch (err) { /* already stopped */ } this.rec = null; }
    },
    begin: function () {
      const self = this;
      if (!this.active) return;
      const rec = new SpeechRec();
      rec.lang = this.lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      this.acted = {};
      rec.onresult = function (ev) {
        for (let k = ev.resultIndex; k < ev.results.length; k++) {
          const text = ev.results[k][0].transcript;
          self.say('“' + text.trim() + '”');
          const cmd = parseVoiceCommand(text);
          if (cmd && !self.acted[k]) { self.acted[k] = true; runVoice(cmd); }
        }
      };
      rec.onerror = function (ev) {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          self.active = false;
          toast('Microphone access was blocked. Using MANUAL instead.', 3600);
          applyMode('manual', true);
        } else if (ev.error === 'network') {
          toast('Voice recognition needs an internet connection', 3200);
        }
      };
      rec.onend = function () {                         // Chrome ends a session every so often: start a new one
        if (!self.active) return;
        self.restartTimer = win.setTimeout(function () { self.begin(); }, 250);
      };
      this.rec = rec;
      try { rec.start(); } catch (err) { /* start() while already running */ }
    },
    toggleLang: function () {
      this.lang = this.lang === 'en-US' ? 'ru-RU' : 'en-US';
      ui.voiceLang.textContent = this.lang === 'ru-RU' ? 'RU' : 'EN';
      if (this.active) { const was = this.rec; this.rec = null; if (was) { was.onend = null; try { was.abort(); } catch (err) { /* ignore */ } } this.begin(); }
    },
    say: function (text) { ui.voiceText.textContent = text; },
  };

  function runVoice(cmd) {
    switch (cmd.type) {
      case 'goto': goTo(cmd.value); break;
      case 'next': next(); break;
      case 'prev': prev(); break;
      case 'first': goTo(0); break;
      case 'last': goTo(N - 1); break;
      case 'pause': if (state.mode === 'auto') pauseAuto(); break;
      case 'play': if (auto.isPaused()) resumeAuto(); else if (state.mode === 'voice') setMode('auto'); break;
      case 'fullscreen': toggleFullscreen(); break;
      case 'help': toggleHelp(); break;
      case 'scroll': toggleView(); break;
      case 'mode': setMode(cmd.value); break;
      default: break;
    }
  }

  /* ------------------------------------------------------------------------ input */
  const doubleR = createDoubleKey(600);
  const wheel = createWheelStepper({ threshold: 40, lockMs: 800, quietMs: 120 });
  let idleTimer = 0;
  function poke() {
    html.classList.remove('idle');
    win.clearTimeout(idleTimer);
    idleTimer = win.setTimeout(function () { if (!state.helpOpen) html.classList.add('idle'); }, 3000);
  }

  function perform(act) {
    switch (act) {
      case 'next': next(); break;
      case 'prev': prev(); break;
      case 'first': goTo(0); break;
      case 'last': goTo(N - 1); break;
      case 'pause': togglePause(); break;
      case 'play': if (auto.isPaused()) resumeAuto(); else if (state.mode !== 'auto') setMode('auto'); break;
      case 'hold': pauseAuto(); break;
      case 'fullscreen': toggleFullscreen(); break;
      case 'scroll-key': if (doubleR.press(win.performance.now())) toggleView(); break;
      case 'help': toggleHelp(); break;
      case 'escape': toggleHelp(false); break;
      case 'mode': cycleMode(); break;
      case 'voice': setMode(state.mode === 'voice' ? 'manual' : 'voice'); break;
      case 'durations': cycleDurations(); break;
      default: break;
    }
  }

  function bindInput() {
    win.addEventListener('keydown', function (e) {
      poke();
      const target = e.target;
      const act = keyAction(e, {
        targetIsButton: !!(target && target.closest && target.closest('button')),
        helpOpen: state.helpOpen,
      });
      if (!act) return;
      e.preventDefault();
      if (e.repeat) return;
      perform(act);
    }, true);

    // 3 · wheel: one slide per gesture in the presentation, Lenis-smoothed scrolling in the scroll view
    win.addEventListener('wheel', function (e) {
      poke();
      if (state.view !== 'present' || state.helpOpen || e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? win.innerHeight : 1;
      const dy = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
      const dir = wheel.feed(dy, win.performance.now());
      if (dir > 0) next(); else if (dir < 0) prev();
    }, { passive: false });

    // 4 · click: left 28% of the screen goes back, the rest goes forward
    stage.addEventListener('click', function (e) {
      if (state.view !== 'present') return;
      const sel = win.getSelection && win.getSelection();
      if (sel && String(sel).length > 0) return;           // the reader is selecting text
      if (e.clientX < win.innerWidth * 0.28) prev(); else next();
    });

    // touch: horizontal swipe
    let sx = 0, sy = 0, st = 0;
    stage.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') { sx = e.clientX; sy = e.clientY; st = e.timeStamp; } });
    stage.addEventListener('pointerup', function (e) {
      if (e.pointerType !== 'touch' || state.view !== 'present') return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (e.timeStamp - st < 700 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0) next(); else prev(); }
    });

    ['pointermove', 'pointerdown', 'touchstart'].forEach(function (name) { win.addEventListener(name, poke, { passive: true }); });

    // A mouse click hands focus back to the deck, so Space keeps meaning "next". Keyboard activation keeps its focus.
    function onPress(el, fn) {
      el.addEventListener('click', function (e) { fn(); if (e.detail > 0) el.blur(); });
    }

    // 5 · progress-bar jump: every chapter tick is a button
    ui.tlHits.forEach(function (btn) {
      onPress(btn, function () { goTo(parseInt(btn.getAttribute('data-index'), 10)); });
    });
    ui.modeBtns.forEach(function (b) { onPress(b, function () { setMode(b.getAttribute('data-mode')); }); });
    onPress(ui.btnPause, togglePause);
    onPress(ui.btnScroll, toggleView);
    onPress(ui.btnFull, toggleFullscreen);
    onPress(ui.btnHelp, function () { toggleHelp(); });
    onPress(ui.voiceLang, function () { voice.toggleLang(); });
    ui.help.addEventListener('click', function (e) { if (e.target === ui.help) toggleHelp(false); });
    if (!voice.supported) {
      ui.modeBtns.forEach(function (b) {
        if (b.getAttribute('data-mode') === 'voice') b.title = 'Voice control needs Chrome or Edge with a microphone';
      });
    }

    doc.addEventListener('fullscreenchange', syncFullscreenButton);
    doc.addEventListener('webkitfullscreenchange', syncFullscreenButton);
    doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'visible') keepAwake(); });

    let resizeTimer = 0;
    win.addEventListener('resize', function () {
      win.clearTimeout(resizeTimer);
      resizeTimer = win.setTimeout(function () {
        if (state.view === 'present') {
          proxyInner.style.height = (N * H + proxy.clientHeight) + 'px';
          if (lenis && typeof lenis.resize === 'function') lenis.resize();
        }
        if (hasGsap) win.ScrollTrigger.refresh();
      }, 150);
    });

    // reveal.js moves between pages by itself in the scroll view: follow it
    Reveal.on('slidechanged', function (e) {
      if (state.view !== 'scroll') return;
      state.index = e.indexh || 0;
      afterSlide(state.index);
    });
  }

  /* --------------------------------------------------------------------- start up */
  function fail(err) {
    if (win.console) win.console.error('[pacific-war]', err);
    html.classList.add('pw-failed');
  }

  function onReady() {
    if (hasGsap) {
      win.gsap.registerPlugin(win.ScrollTrigger);
      win.gsap.ticker.lagSmoothing(0);
      win.gsap.ticker.add(function (time) { if (lenis) lenis.raf(time * 1000); });   // Lenis runs on GSAP's ticker
    } else {
      const frame = function (t) { if (lenis) lenis.raf(t); win.requestAnimationFrame(frame); };
      win.requestAnimationFrame(frame);
    }
    const startAt = clamp((parseInt(params.get('start'), 10) || 1) - 1, 0, N - 1);
    if (startAt > 0) Reveal.slide(startAt);
    enterPresent();
    bindInput();
    const wanted = params.get('mode');
    applyMode(wanted === 'manual' || wanted === 'voice' ? wanted : 'auto', true);
    if (state.mode === 'voice' && !voice.supported) applyMode('manual', true);
    poke();
    html.classList.add('pw-ready');
    if (win.document.fonts && win.document.fonts.ready && hasGsap) {
      win.document.fonts.ready.then(function () { win.ScrollTrigger.refresh(); });
    }
  }

  try { win.sessionStorage.removeItem('reveal-scroll-top'); win.sessionStorage.removeItem('reveal-scroll-origin'); } catch (err) { /* storage blocked */ }
  prepareDom();
  try {
    Promise.resolve(Reveal.initialize(REVEAL_CONFIG)).then(onReady).catch(fail);
  } catch (err) {
    fail(err);
  }

  // Offline after the first visit: the service worker caches the page, the pinned CDN files and the fonts.
  if ('serviceWorker' in win.navigator && /^https?:$/.test(win.location.protocol) && !params.has('nosw')) {
    win.addEventListener('load', function () { win.navigator.serviceWorker.register('sw.js').catch(function () { /* optional */ }); });
  }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
