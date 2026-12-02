"""Structure checks on the built index.html (run: python3 -m pytest tests -q).

These do not need a browser or network. Browser behaviour with the real
libraries is checked separately against the deployed page.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
sys.path.insert(0, str(SRC))

import build  # noqa: E402
import slides as deck  # noqa: E402

PINNED = [
    "https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reveal.js",
    "https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reveal.css",
    "https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reset.css",
    "https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js",
    "https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/ScrollTrigger.min.js",
    "https://cdn.jsdelivr.net/npm/lenis@1.3.30/dist/lenis.min.js",
]


@pytest.fixture(scope="module")
def page(tmp_path_factory):
    out = tmp_path_factory.mktemp("build") / "index.html"
    build.build(out)
    return out.read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def soup(page):
    return BeautifulSoup(page, "lxml")


@pytest.fixture(scope="module")
def order():
    return json.loads((SRC / "content" / "deck.json").read_text(encoding="utf-8"))["order"]


def test_twelve_slides_in_deck_order(soup, order):
    ids = [s["id"] for s in soup.select(".slides > section.pw-slide")]
    assert ids == order and len(ids) == 12


def test_speech_is_exactly_500_words(soup):
    words = sum(len(p.get_text().split()) for p in soup.select(".pw-speech"))
    assert words == 500


def test_every_slide_has_bold_collocations(soup):
    for s in soup.select(".pw-slide"):
        bold = s.select(".pw-speech b")
        assert len(bold) >= 3, f"{s['id']} has only {len(bold)} bold phrases"
        assert s.select_one(".pw-colls"), f"{s['id']} has no collocation list"
    assert len(soup.select(".pw-speech b")) >= 40


def test_each_slide_has_the_three_parallax_layers(soup):
    for s in soup.select(".pw-slide"):
        assert s.select_one(".pw-photo"), s["id"]
        assert s.select_one(".pw-fg"), s["id"]
        if s["id"] != "conclusion":
            assert s.select_one(".pw-mid svg"), s["id"]
    # the closing slide draws a crane in the middle layer
    assert soup.select_one("#conclusion .pw-mid .pw-crane")


def test_route_slides_have_drawable_paths_and_markers(soup):
    for sid in ("cover", "background", "ultimatum", "pearl-harbor", "battles", "island-hopping"):
        routes = soup.select(f"#{sid} .pwm-route")
        assert routes, sid
        assert all(r.get("pathlength") == "1" for r in routes), sid
    battles = [m.select_one(".pwm-lbl").get_text() for m in soup.select("#battles .pwm-mark") if m.select_one(".pwm-lbl")]
    for name in ("Pearl Harbor", "Midway", "Iwo Jima", "Okinawa"):
        assert name in battles


def test_every_map_view_stays_on_the_drawn_grid(soup):
    """A view must never show the end of the world: the grid is drawn from lon -30 to 350 and lat -90 to 90."""
    import mapgeo
    c = mapgeo.BLEED / (1 + 2 * mapgeo.BLEED)          # share of the viewBox the 16:9 slice crops on each side
    lo_x, hi_x = (-30 - 105) * 9.4, (350 - 105) * 9.4
    lo_y, hi_y = (52 - 90) * 10, (52 + 90) * 10
    maps = soup.select("svg.pwm")
    assert len(maps) >= 11
    for svg in maps:
        x, y, w, h = map(float, svg["viewbox"].split())
        seen = (x + c * w, x + (1 - c) * w, y + c * h, y + (1 - c) * h)
        assert lo_x <= seen[0] and seen[1] <= hi_x and lo_y <= seen[2] and seen[3] <= hi_y, (svg.get("aria-label"), seen)


def test_land_fades_in_instead_of_ending_in_a_straight_cut(page):
    """The hand-drawn coast starts at lon 60; its west edge must be feathered, not a visible line."""
    assert 'id="pwm-fade-fill"' in page and 'id="pwm-fade-line"' in page
    assert re.search(r"\.pwm-land path\s*\{[^}]*fill:\s*url\(#pwm-fade-fill\)", page)


def test_counters_carry_their_final_value(soup):
    counters = soup.select(".pw-fig__n")
    assert len(counters) >= 20
    for n in counters:
        assert re.fullmatch(r"\d+(\.\d+)?", n["data-count"])
        assert n.get_text().strip(), "counter text is the no-JS fallback"


def test_libraries_are_pinned_and_cors_ready(page):
    for url in PINNED:
        tag = re.search(r'<(?:script|link)[^>]*' + re.escape(url) + r'[^>]*>', page)
        assert tag, url
        assert 'crossorigin="anonymous"' in tag.group(0), url
    fonts = re.search(r'<link[^>]*fonts\.googleapis\.com/css2[^>]*>', page).group(0)
    for family in ("Bebas+Neue", "Oswald", "Source+Serif+4", "Stardos+Stencil"):
        assert family in fonts
    assert 'crossorigin="anonymous"' in fonts


def test_everything_else_is_inline(page):
    assert not re.findall(r'<script[^>]+src="(?!https://cdn\.jsdelivr\.net/)', page)
    assert not re.findall(r'<link[^>]+rel="stylesheet"[^>]+href="(?!https://(cdn\.jsdelivr\.net|fonts\.googleapis\.com)/)', page)
    assert page.count("--plate-") >= 9 + 12   # nine definitions, used by the slides
    assert "--grain: url(data:image/png" in page


def test_no_placeholders_or_ellipsis_stubs(page):
    assert not re.findall(r"@@[A-Z_]+@@", page)
    script = re.search(r"<script>\n(.*?)</script>", page, re.S).group(1)
    assert "TODO" not in script and "FIXME" not in script
    assert not re.search(r"(?m)^\s*\.\.\.\s*$", script), "a line with only ... looks like a stub"


def test_script_parses(page, tmp_path):
    script = re.search(r"<script>\n(.*?)</script>", page, re.S).group(1)
    f = tmp_path / "deck.js"
    f.write_text(script, encoding="utf-8")
    res = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


def test_reveal_autoslide_is_off_and_transitions_are_cinematic(page):
    assert re.search(r"autoSlide:\s*0\b", page)
    assert "transition: 'fade'" in page and "transitionSpeed: 'slow'" in page
    assert "cubic-bezier(0.22, 1, 0.36, 1)" in page
    assert re.search(r"transition-duration:\s*900ms\s*!important", page)


def test_smart_durations_follow_the_brief():
    out = subprocess.run(
        ["node", "-e", "console.log(JSON.stringify(require('./src/logic.js').SLIDE_DURATIONS))"],
        cwd=ROOT, capture_output=True, text=True, check=True)
    d = json.loads(out.stdout)
    assert len(d) == 12
    assert all(6000 <= d[i] <= 10000 for i in (0, 11)), "title and closing: 6-10 s"
    assert all(18000 <= d[i] <= 22000 for i in (3, 4, 5, 8, 9)), "battles and key events: 18-22 s"
    assert all(14000 <= d[i] <= 16000 for i in (1, 2, 6, 7, 10)), "ordinary slides: 14-16 s"


def test_every_duration_has_a_comment_naming_its_slide():
    src = (SRC / "logic.js").read_text(encoding="utf-8")
    block = src[src.index("const SLIDE_DURATIONS"):src.index("];", src.index("const SLIDE_DURATIONS"))]
    lines = [l for l in block.splitlines() if re.match(r"\s*\d+,", l)]
    assert len(lines) == 12 and all("//" in l for l in lines)


def test_help_overlay_lists_every_control(soup):
    text = soup.select_one("#pw-help").get_text(" ", strip=True)
    for needle in ("Next slide", "Previous slide", "Click", "wheel", "Pause", "Fullscreen", "Scroll view",
                   "Mode", "Voice", "Timing", "Jump to a chapter", "Say (English)", "Say (Russian)"):
        assert needle in text, needle
    keys = [k.get_text() for k in soup.select("#pw-help kbd")]
    for key in ("A", "F", "R", "M", "V", "D", "?", "Esc", "Home", "End", "Space"):
        assert key in keys, key


def test_mode_switcher_and_controls_exist(soup):
    modes = [b["data-mode"] for b in soup.select(".pw-modes button")]
    assert modes == ["auto", "manual", "voice"]
    for ident in ("pw-btn-pause", "pw-btn-scroll", "pw-btn-full", "pw-btn-help", "pw-paused", "pw-timeline",
                  "pw-topbar", "pw-timebar", "pw-voice", "pw-toast", "pw-help", "pw-proxy", "pw-proxy-inner"):
        assert soup.find(id=ident), ident
    assert "PAUSED" in soup.find(id="pw-paused").get_text() and "press A" in soup.find(id="pw-paused").get_text()


def test_timeline_has_twelve_chapter_buttons_and_five_years(soup):
    hits = soup.select(".pw-tl__hit")
    assert [h["data-index"] for h in hits] == [str(i) for i in range(12)]
    assert len(soup.select(".pw-tl__tick")) == 12
    assert [s.get_text() for s in soup.select(".pw-tl__years span")] == ["1941", "1942", "1943", "1944", "1945"]


def test_ids_are_unique(soup):
    ids = [t["id"] for t in soup.find_all(id=True)]
    dupes = {i for i in ids if ids.count(i) > 1}
    assert not dupes, dupes


def test_progress_bar_uses_a_css_scroll_timeline(page):
    assert re.search(r"animation-timeline:\s*--pw-proxy", page)
    assert re.search(r"scroll-timeline:\s*--pw-proxy y", page)
    assert re.search(r"timeline-scope:\s*--pw-proxy,\s*--pw-stage", page)


def test_gsap_never_tweens_layout_properties(page):
    script = re.search(r"<script>\n(.*?)</script>", page, re.S).group(1)
    tween_calls = re.findall(r"\.(?:fromTo|from|to|set)\((.*)", script)
    forbidden = re.compile(r"\b(width|height|top|left|right|bottom|margin\w*|padding\w*|fontSize|lineHeight)\s*:")
    offenders = [c for c in tween_calls if forbidden.search(c)]
    assert not offenders, offenders


def test_will_change_is_limited_to_hot_slides_and_few_fixed_layers():
    css = re.sub(r"/\*.*?\*/", "", (SRC / "styles.css").read_text(encoding="utf-8"), flags=re.S)
    for m in re.finditer(r"([^{}]+)\{[^{}]*will-change[^{}]*\}", css):
        selector = m.group(1).strip()
        assert ".is-hot" in selector or selector.startswith(("#pw-grain", "#pw-timebar", ".pw-tl__fill")), selector


def test_service_worker_precaches_what_the_page_loads(page):
    sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    for url in PINNED:
        assert url in sw, url
    fonts = re.search(r'href="(https://fonts\.googleapis\.com/css2[^"]+)"', page).group(1).replace("&amp;", "&")
    assert fonts in sw


def test_vercel_config_serves_the_service_worker_fresh():
    cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    sw = next(h for h in cfg["headers"] if h["source"] == "/sw.js")
    headers = {x["key"].lower(): x["value"] for x in sw["headers"]}
    assert "must-revalidate" in headers["cache-control"] and headers["service-worker-allowed"] == "/"


def test_committed_index_html_is_the_current_build(page):
    committed = (ROOT / "index.html").read_text(encoding="utf-8")
    assert committed == page, "index.html is stale: run python3 src/build.py"


def test_slides_never_transition_their_height():
    """Without reveal.css (the fallback) `transition-property` defaults to `all`; a slide whose height changes from
    100% to 100vh then grows for 900 ms and the layout depends on when it is measured."""
    css = (ROOT / "src" / "styles.css").read_text()
    block = css[css.index(".reveal .slides > section {"):]
    block = block[: block.index("}")]
    prop = [l for l in block.splitlines() if "transition-property" in l]
    assert prop, "transition-property must be spelled out"
    assert "all" not in prop[0] and "height" not in prop[0]
