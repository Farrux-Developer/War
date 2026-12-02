"""Regression tests for what the real libraries do to the page.

The layout tests run with every CDN file blocked, so reveal.js never touches the DOM and these two bugs stayed hidden
until the live site was opened with the real libraries:

  1. reveal.js 6 gives `.reveal .slides > section` `position:absolute; width:100%` and no height. Every layer inside a
     slide is absolutely positioned, so the section collapsed to 0 px and the stage rendered blank.
  2. reveal.js clones every slide into a `.slide-background` div and copies the slide's class list onto it, so a bare
     `.pw-slide` selector matched 24 elements. The 12 clones come first in the DOM, so every scene was built for a
     clone (GSAP: "target null not found") and the real slides got indexes 12..23, past the end of the scroll proxy.

No network is needed: reveal.js is replaced by a stand-in that reproduces exactly those two behaviours and takes the
relevant rules from reveal.css 6.0.2 as a fixture; GSAP is replaced by a recorder that reports unresolved targets
the way GSAP does.
"""
import json
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

CHROME = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
pytestmark = pytest.mark.skipif(CHROME is None, reason="Chrome not available")

import build  # noqa: E402

W, H = 1920, 1080

# The rules of reveal.css 6.0.2 that decide a slide's size and visibility in the present view (copied, not invented).
REVEAL_CSS = """
.reveal-viewport{height:100%;margin:0;line-height:1;position:relative;overflow:hidden}
.reveal{touch-action:pinch-zoom;width:100%;height:100%;position:relative;overflow:hidden}
.reveal .slides{pointer-events:none;z-index:1;text-align:center;perspective:600px;width:100%;height:100%;margin:auto;position:absolute;inset:0;overflow:visible}
.reveal .slides>section{perspective:600px}
.reveal .slides>section,.reveal .slides>section>section{pointer-events:auto;z-index:10;transform-style:flat;width:100%;transition:transform .8s,visibility .8s,opacity .8s;display:none;position:absolute}
.reveal .slides>section.present,.reveal .slides>section>section.present{z-index:11;opacity:1;display:block}
.reveal .slides>section.past,.reveal .slides>section.future{opacity:0}
.reveal .backgrounds{perspective:600px;width:100%;height:100%;position:absolute;top:0;left:0}
.reveal .slide-background{opacity:0;visibility:hidden;background-color:#0000;width:100%;height:100%;transition:all .8s;display:none;position:absolute;overflow:hidden}
.reveal .slide-background.present{opacity:1;visibility:visible;z-index:2;display:block}
"""

# What matters of reveal.js here: the backgrounds div with one class-copying clone per slide, and the present/past/future
# classes. `slide()` and `getIndices()` are enough for the runtime to run.
FAKE_REVEAL = """
window.Reveal = (function () {
  var idx = 0;
  function sections() { return Array.prototype.slice.call(document.querySelectorAll('.reveal .slides > section')); }
  function paint() {
    sections().forEach(function (s, i) {
      var c = i < idx ? 'past' : i > idx ? 'future' : 'present';
      s.classList.remove('past', 'present', 'future'); s.classList.add(c);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.backgrounds > .slide-background'), function (b, i) {
      var c = i < idx ? 'past' : i > idx ? 'future' : 'present';
      b.classList.remove('past', 'present', 'future'); b.classList.add(c);
    });
  }
  return {
    initialize: function () {
      var wrap = document.querySelector('.reveal'), bg = document.createElement('div');
      bg.className = 'backgrounds';
      sections().forEach(function (s) {
        var d = document.createElement('div');
        d.className = 'slide-background ' + s.className;       // reveal.js copies the slide's classes
        bg.appendChild(d);
      });
      wrap.insertBefore(bg, wrap.firstChild);
      paint();
      return Promise.resolve();
    },
    configure: function () {}, on: function () {}, off: function () {},
    getIndices: function () { return { h: idx, v: 0 }; },
    slide: function (h) { idx = h; paint(); },
    toggleScrollView: function () {}, isScrollView: function () { return false; },
  };
})();
"""

# GSAP stand-in that records what GSAP would warn about: a null, '' or empty-array target ("GSAP target not found").
FAKE_GSAP = """
(function () {
  var rec = window.__gsapRec = { misses: [], starts: [] };
  function bad(t, how) {
    if (t == null || t === '' || (Array.isArray(t) && t.length === 0)) rec.misses.push(how);
  }
  function chain(o) {
    ['to', 'from', 'fromTo', 'set'].forEach(function (m) { o[m] = function (t) { bad(t, m); return o; }; });
    o.restart = function () { return o; }; o.kill = function () { return o; };
    return o;
  }
  window.gsap = {
    registerPlugin: function () {},
    ticker: { lagSmoothing: function () {}, add: function () {} },
    context: function (fn) { fn(); return { revert: function () {} }; },
    timeline: function (vars) {
      var st = vars && vars.scrollTrigger;
      if (st && typeof st.start === 'number') rec.starts.push(st.start);
      return chain({});
    },
    fromTo: function (t) { bad(t, 'gsap.fromTo'); return chain({}); },
    to: function (t) { bad(t, 'gsap.to'); return chain({}); },
  };
  window.ScrollTrigger = { update: function () {}, refresh: function () {} };
})();
"""


@pytest.fixture(scope="module")
def live(tmp_path_factory):
    out = tmp_path_factory.mktemp("reveal") / "index.html"
    build.build(out)
    from playwright.sync_api import sync_playwright

    def serve(route):
        url = route.request.url
        if url.endswith("/reveal.css"):
            route.fulfill(body=REVEAL_CSS, content_type="text/css")
        elif url.endswith("/reveal.js"):
            route.fulfill(body=FAKE_REVEAL, content_type="application/javascript")
        elif url.endswith("/gsap.min.js"):
            route.fulfill(body=FAKE_GSAP, content_type="application/javascript")
        elif url.endswith("/ScrollTrigger.min.js"):
            route.fulfill(body="", content_type="application/javascript")
        elif url.startswith("http"):
            route.abort()
        else:
            route.continue_()

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": W, "height": H})
        page.route("**/*", serve)
        page.goto(out.as_uri() + "?motion=full&nosw")
        page.wait_for_function("document.documentElement.classList.contains('pw-ready')", timeout=8000)
        page.wait_for_timeout(300)
        data = page.evaluate("""() => {
          const sec = document.querySelector('.reveal .slides > section.present');
          const r = sec.getBoundingClientRect();
          const fg = sec.querySelector('.pw-fg').getBoundingClientRect();
          const photo = sec.querySelector('.pw-photo').getBoundingClientRect();
          return {
            failed: document.documentElement.classList.contains('pw-failed'),
            slideH: r.height, slideW: r.width, fgH: fg.height, photoH: photo.height,
            sections: document.querySelectorAll('section.pw-slide').length,
            clones: document.querySelectorAll('.slide-background.pw-slide').length,
            hot: [...document.querySelectorAll('.is-hot')].map(e => e.tagName),
            rec: window.__gsapRec,
          };
        }""")
        browser.close()
    return data


def test_the_run_is_not_the_plain_fallback(live):
    assert live["failed"] is False
    assert live["clones"] == 12 and live["sections"] == 12, "the stand-in must reproduce reveal.js's 12 background clones"


def test_the_present_slide_fills_the_stage(live):
    """The collapsed slide (0 px high) is what made the live site blank."""
    assert live["slideH"] == pytest.approx(H, abs=1), live
    assert live["slideW"] == pytest.approx(W, abs=1), live
    assert live["photoH"] > H * 0.9, "the photo layer has nothing to fill if the slide collapses"
    assert live["fgH"] == pytest.approx(H, abs=2), "the copy layer must fill the slide"


def test_every_gsap_target_resolves(live):
    """'GSAP target null not found' meant a scene was being built for a background clone that has no layers."""
    assert live["rec"]["misses"] == [], json.dumps(live["rec"]["misses"])


def test_scroll_zones_cover_the_twelve_real_slides_only(live):
    """With 24 matches the real slides started at 12000 px, past the end of the 12-slide scroll proxy."""
    starts = live["rec"]["starts"]
    assert starts, "no scrubbed timelines were built"
    assert max(starts) < 12 * 1000
    assert {0, 11000} <= set(starts)


def test_only_real_slides_are_marked_hot(live):
    assert live["hot"] and set(live["hot"]) == {"SECTION"}
