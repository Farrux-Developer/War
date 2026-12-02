"""Layout checks in a real Chrome at TV size (1920x1080), without the CDN libraries.

With reveal.js unreachable the page falls back to a plain stack of slides, one per
screen, which is exactly the resting layout of each slide. Fonts fall back to wider
system fonts, so the headline is measured with Bebas Neue's approximate widths
instead; everything else is measured as rendered (wider fonts only make the check
stricter). Skipped when Playwright or Chrome is missing.
"""
import re
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

playwright = pytest.importorskip("playwright.sync_api")
CHROME = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
pytestmark = pytest.mark.skipif(CHROME is None, reason="Chrome not available")

import build  # noqa: E402

W, H = 1920, 1080
BEBAS_EM = 0.43     # average capital advance of Bebas Neue incl. 0.05em letter-spacing
BEBAS_SPACE = 0.2

MEASURE = """
() => {
  const out = [];
  for (const s of document.querySelectorAll('.pw-slide')) {
    const sr = s.getBoundingClientRect();
    const rel = (el) => { const r = el.getBoundingClientRect(); return [r.left - sr.left, r.top - sr.top, r.right - sr.left, r.bottom - sr.top]; };
    const one = (sel) => { const e = s.querySelector(sel); return e ? rel(e) : null; };
    const title = s.querySelector('.pw-title');
    const cs = title ? getComputedStyle(title) : null;
    out.push({
      id: s.id,
      eyebrow: one('.pw-eyebrow'),
      figs: one('.pw-figs'),
      speech: one('.pw-speech'),
      colls: one('.pw-colls'),
      points: one('.pw-points'),
      title: title ? { rect: rel(title), fs: parseFloat(cs.fontSize), maxw: Math.min(parseFloat(cs.maxWidth) || 1e9, title.getBoundingClientRect().width),
                       text: title.textContent, html: title.innerHTML } : null,
      marks: [...s.querySelectorAll('.pwm-mark')].map((m) => ({
        ring: rel(m.querySelector('.pwm-ring')),
        texts: [...m.querySelectorAll('text')].map((t) => ({ kind: t.getAttribute('class'), txt: t.textContent, rect: rel(t) })),
      })),
    });
  }
  return out;
}
"""


@pytest.fixture(scope="module")
def measured(tmp_path_factory):
    out = tmp_path_factory.mktemp("layout") / "index.html"
    build.build(out)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": W, "height": H})
        page.route("**/*", lambda route: route.abort() if route.request.url.startswith("http") else route.continue_())
        page.goto(out.as_uri())
        page.wait_for_timeout(400)
        assert page.evaluate("document.documentElement.classList.contains('pw-failed')")
        data = page.evaluate(MEASURE)
        browser.close()
    return data


def title_rect(t):
    """Headline box with Bebas Neue widths: greedy word wrap inside the headline's max width."""
    x0, y0, _, _ = t["rect"]
    fs, maxw = t["fs"], t["maxw"]
    lines, widest = 0, 0
    for part in re.split(r"<br\s*/?>", t["html"]):
        words = re.sub(r"<[^>]+>", "", part).split()
        cur = 0
        lines += 1
        for w in words:
            ww = len(w) * BEBAS_EM * fs
            add = ww if cur == 0 else BEBAS_SPACE * fs + ww
            if cur and cur + add > maxw:
                lines += 1
                cur = ww
            else:
                cur += add
            widest = max(widest, cur)
    return [x0, y0, x0 + min(widest, maxw), y0 + lines * 0.94 * fs]


def overlap(a, b, pad=0, vpad=None):
    vpad = pad if vpad is None else vpad
    return not (a[2] + pad <= b[0] or b[2] + pad <= a[0] or a[3] + vpad <= b[1] or b[3] + vpad <= a[1])


# The map layer drifts against the text by up to 2 x (4 % - 2.4 %) of the slide height across a slide (parallax).
PARALLAX_PX = 20


def label_boxes(slide):
    boxes = []
    for i, m in enumerate(slide["marks"]):
        for t in m["texts"]:
            boxes.append((i, t["txt"], t["rect"]))
    return boxes


def test_map_labels_stay_on_screen(measured):
    bad = []
    for s in measured:
        for i, txt, r in label_boxes(s):
            if r[0] < 0.04 * W or r[2] > 0.96 * W or r[1] < 0.04 * H or r[3] > 0.93 * H:
                bad.append((s["id"], txt, [round(v) for v in r]))
        for m in s["marks"]:
            r = m["ring"]
            if r[0] < 0.03 * W or r[2] > 0.97 * W or r[1] < 0.03 * H or r[3] > 0.95 * H:
                bad.append((s["id"], "marker", [round(v) for v in r]))
    assert not bad, bad


def test_map_labels_do_not_overlap_each_other(measured):
    bad = []
    for s in measured:
        boxes = label_boxes(s)
        for a in range(len(boxes)):
            for b in range(a + 1, len(boxes)):
                if boxes[a][0] != boxes[b][0] and overlap(boxes[a][2], boxes[b][2], pad=-2):
                    bad.append((s["id"], boxes[a][1], boxes[b][1]))
    assert not bad, bad


def test_map_labels_stay_clear_of_the_copy(measured):
    bad = []
    for s in measured:
        zones = {k: s[k] for k in ("eyebrow", "figs", "speech", "colls", "points") if s[k]}
        if s["title"]:
            zones["title"] = title_rect(s["title"])
        for i, txt, r in label_boxes(s):
            for name, z in zones.items():
                if overlap(r, z, pad=6, vpad=6 + PARALLAX_PX):
                    bad.append((s["id"], txt, "touches", name))
        for m in s["marks"]:
            for name, z in zones.items():
                if overlap(m["ring"], z, pad=6, vpad=6 + PARALLAX_PX):
                    bad.append((s["id"], "marker", "touches", name))
    assert not bad, bad


def test_the_copy_itself_does_not_collide(measured):
    bad = []
    for s in measured:
        z = {k: s[k] for k in ("figs", "speech", "points") if s[k]}
        if s["title"]:
            z["title"] = title_rect(s["title"])
        names = list(z)
        for a in range(len(names)):
            for b in range(a + 1, len(names)):
                if overlap(z[names[a]], z[names[b]], pad=4):
                    bad.append((s["id"], names[a], names[b]))
    assert not bad, bad
