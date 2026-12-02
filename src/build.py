#!/usr/bin/env python3
"""Build index.html, the single self-contained deck.

    python3 src/build.py [output-path]

Inlines the stylesheet, the script (logic.js + runtime.js), the photo plates and
the film grain (as data URIs), the 12 slides and the shared map. Only the
libraries (reveal.js, GSAP, ScrollTrigger, Lenis) and the Google Fonts come from
a CDN, as asked; sw.js caches them for offline play.
"""
import base64
import re
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent
ROOT = SRC.parent
sys.path.insert(0, str(SRC))

import mapgeo  # noqa: E402
import slides as deck  # noqa: E402

YEARS = [1941, 1942, 1943, 1944, 1945]


def data_uri(path, mime):
    return f"data:{mime};base64," + base64.b64encode(Path(path).read_bytes()).decode("ascii")


def plates_css():
    lines = []
    for p in sorted((SRC / "assets" / "plates").glob("*.jpg")):
        lines.append(f"  --plate-{p.stem}: url({data_uri(p, 'image/jpeg')});")
    lines.append(f"  --grain: url({data_uri(SRC / 'assets' / 'grain.png', 'image/png')});")
    return "\n".join(lines)


def timeline_markup(slide_list):
    n = len(slide_list)
    years = "\n".join(
        f'    <span style="left:{i * 100 / (len(YEARS) - 1):g}%">{y}</span>' for i, y in enumerate(YEARS))
    ticks = "\n".join(f'    <i class="pw-tl__tick" style="--i:{k + 1}"></i>' for k in range(n))
    hits = []
    for k, s in enumerate(slide_list):
        title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s["title"])).strip()
        label = f"{k + 1} · {title}".replace('"', "&quot;")
        hits.append(f'    <button type="button" class="pw-tl__hit" data-index="{k}" data-label="{label}" '
                    f'aria-label="Slide {k + 1}: {title}" style="--i:{k}"></button>')
    return years, ticks, "\n".join(hits)


def build(out_path):
    slide_list = deck.load()
    maps = mapgeo.make_maps()
    slides_html = deck.render(slide_list, maps)
    years, ticks, hits = timeline_markup(slide_list)

    script = "\n".join([(SRC / "logic.js").read_text(encoding="utf-8"), (SRC / "runtime.js").read_text(encoding="utf-8")])
    if "</script" in script.lower():
        raise SystemExit("script contains </script>; cannot inline")
    script = "(function () {\n'use strict';\n" + script + "\n})();"

    page = (SRC / "template.html").read_text(encoding="utf-8")
    parts = {
        "PLATES": plates_css(),
        "STYLES": (SRC / "styles.css").read_text(encoding="utf-8"),
        "BASEMAP": mapgeo.base_group(),
        "SLIDES": slides_html,
        "YEARS": years,
        "TICKS": ticks,
        "HITS": hits,
        "N": str(len(slide_list)),
        "SCRIPT": script,
    }
    for key, value in parts.items():
        page = page.replace(f"@@{key}@@", value)
    left = re.findall(r"@@[A-Z_]+@@", page)
    if left:
        raise SystemExit(f"unfilled placeholders: {left}")

    Path(out_path).write_text(page, encoding="utf-8", newline="\n")
    words = sum(deck.words(s["speech"]) for s in slide_list)
    print(f"wrote {out_path}: {len(page.encode('utf-8')) / 1024:.0f} KiB, {len(slide_list)} slides, {words} words")
    return page


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else ROOT / "index.html")
