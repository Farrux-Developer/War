"""Slide content for the deck.

The 500-word script, key points and collocations live in src/content/*.html
(the Prompt 1 deliverable). This module reads them in deck order and adds the
presentation data: figures for the counters, photo plate and crop. Slide timing
(SLIDE_DURATIONS) lives in logic.js, next to the auto-slide code.
"""
import json
import re
from pathlib import Path

CONTENT = Path(__file__).parent / "content"

# (value, format, prefix, suffix, label). format: int = thousands separators, year/plain = digits only.
# Every number comes from the slide's own text or key points.
FIGURES = {
    "cover": [(1941, "year", "", "", "War begins"), (1945, "year", "", "", "War ends")],
    "background": [(1895, "year", "", "", "Defeats China"), (1905, "year", "", "", "Defeats Russia"),
                   (1937, "year", "", "", "War on China")],
    "ultimatum": [(1941, "year", "", "", "Oil embargo"), (26, "plain", "", " Nov", "Hull Note")],
    "pearl-harbor": [(2400, "int", "", "+", "Americans killed"), (353, "plain", "", "", "Japanese aircraft"),
                     (7, "plain", "", " Dec", "Sunday, 1941")],
    "battles": [(4, "plain", "", "", "Carriers lost at Midway"), (1942, "year", "", "", "Midway"),
                (1945, "year", "", "", "Iwo Jima, Okinawa")],
    "island-hopping": [(6, "plain", "", " months", "Guadalcanal"), (1944, "year", "", "", "Saipan taken"),
                       (1944, "year", "", "", "Tojo resigns")],
    "atrocities": [(1937, "year", "", "", "Nanjing"), (1942, "year", "", "", "Bataan"),
                   (1945, "year", "", "", "Cabanatuan raid")],
    "civilians": [(120000, "int", "", "", "Japanese Americans held"), (1945, "year", "", "", "Tokyo firebombing"),
                  (1944, "year", "", "", "Philippines restored")],
    "potsdam": [(26, "plain", "", " Jul", "Potsdam Declaration"), (6, "plain", "", " Aug", "Hiroshima"),
                (9, "plain", "", " Aug", "Nagasaki")],
    "surrender": [(15, "plain", "", " Aug", "Emperor's broadcast"), (2, "plain", "", " Sep", "Signing, USS Missouri"),
                  (1947, "year", "", "", "New constitution")],
    "outcome": [(1945, "year", "", "", "Japan surrenders"), (1952, "year", "", "", "Occupation ends")],
    "conclusion": [],
}

# plate name, background-position, extra zoom, mirrored. Plates are shared, so crops keep neighbours apart.
PHOTOS = {
    "cover": ("fleet", "50% 55%", 1.00, False),
    "background": ("dispatch", "50% 40%", 1.15, False),
    "ultimatum": ("passage", "30% 55%", 1.25, True),
    "pearl-harbor": ("harbor", "50% 55%", 1.00, False),
    "battles": ("carrier", "50% 55%", 1.00, False),
    "island-hopping": ("beachhead", "50% 55%", 1.00, False),
    "atrocities": ("stillness", "62% 62%", 1.45, False),
    "civilians": ("harbor", "14% 25%", 1.85, True),
    "potsdam": ("dispatch", "72% 80%", 1.60, True),
    "surrender": ("address", "50% 50%", 1.00, False),   # crossfades to plate "bay" mid-slide
    "outcome": ("stillness", "50% 55%", 1.00, True),
    "conclusion": ("passage", "50% 45%", 1.00, False),
}
PHOTO_B = {"surrender": ("bay", "50% 60%", 1.00, False)}

VARIANT = {"pearl-harbor": "alert", "atrocities": "somber", "civilians": "somber"}


def _strip(s):
    return re.sub(r"\s+", " ", s).strip()


def parse(path):
    t = Path(path).read_text(encoding="utf-8")
    sid = re.search(r'<section id="([^"]+)"', t).group(1)
    eyebrow = _strip(re.search(r'<p class="eyebrow">(.*?)</p>', t, re.S).group(1))
    title_m = re.search(r"<h([12])>(.*?)</h\1>", t, re.S)
    speech = _strip(re.search(r'<p class="speech">(.*?)</p>', t, re.S).group(1))
    side = re.search(r'<div class="side">(.*?)</div>', t, re.S).group(1)
    points = [_strip(x) for x in re.findall(r"<li>(.*?)</li>", side, re.S)]
    colls = _strip(re.search(r'<div class="colls">.*?<p class="small">(.*?)</p>', t, re.S).group(1))
    foot = _strip(re.search(r'<p class="foot">(.*?)</p>', t, re.S).group(1))
    return dict(id=sid, eyebrow=eyebrow, title=_strip(title_m.group(2)), level=int(title_m.group(1)),
                speech=speech, points=points, colls=colls, foot=foot)


def load():
    order = json.loads((CONTENT / "deck.json").read_text(encoding="utf-8"))["order"]
    files = {parse(p)["id"]: p for p in sorted(CONTENT.glob("[0-9][0-9]-*.html"))}
    slides = []
    for n, sid in enumerate(order, 1):
        s = parse(files[sid])
        s["n"] = n
        slides.append(s)
    return slides


def words(html):
    # Tags are removed without adding spaces, so "<b>war</b>." stays one token.
    return len(re.sub(r"<[^>]+>", "", html).split())


def fmt_value(value, kind):
    return f"{value:,}" if kind == "int" else str(value)


def title_class(title):
    plain = re.sub(r"<[^>]+>", " ", title)
    n = len(plain)
    return "pw-title--xl" if n < 22 else "pw-title--l" if n < 34 else "pw-title--m"


def render(slides, maps):
    out = []
    total = len(slides)
    for s in slides:
        sid = s["id"]
        plate, pos, zoom, flip = PHOTOS[sid]
        style = [f"--plate:var(--plate-{plate})", f"--pos:{pos}", f"--zoom:{zoom}", f"--flip:{-1 if flip else 1}"]
        photo_b = ""
        if sid in PHOTO_B:
            p2, pos2, zoom2, flip2 = PHOTO_B[sid]
            style += [f"--plate2:var(--plate-{p2})", f"--pos2:{pos2}", f"--zoom2:{zoom2}", f"--flip2:{-1 if flip2 else 1}"]
            photo_b = '<div class="pw-photo__img pw-photo__img--b"></div>'
        variant = VARIANT.get(sid, "")
        ch, _, date = s["eyebrow"].partition(" · ")
        title_tag = "h1" if s["level"] == 1 else "h2"
        title_html = s["title"]
        figs = "".join(
            f'<div class="pw-fig"><span class="pw-fig__n" data-count="{v}" data-fmt="{k}" data-prefix="{pre}" '
            f'data-suffix="{suf}">{pre}{fmt_value(v, k)}{suf}</span><span class="pw-fig__l">{lab}</span></div>'
            for v, k, pre, suf, lab in FIGURES[sid])
        figs_html = f'<div class="pw-figs">{figs}</div>' if figs else ""
        mid = maps.get(sid)
        if sid == "conclusion":
            mid = CRANE
        mid_html = f'<div class="pw-mid" aria-hidden="true">{mid}</div>' if mid else ""
        points = "".join(f"<li>{p}</li>" for p in s["points"])
        classes = "pw-slide" + (f" pw-slide--{variant}" if variant else "") + (" pw-slide--map" if sid in maps else "")
        out.append(f'''<section class="{classes}" id="{sid}" data-title="{re.sub(r"<[^>]+>", " ", s["title"]).strip()}" data-date="{date}" style="{';'.join(style)}">
  <figure class="pw-photo" aria-hidden="true"><div class="pw-photo__zoom"><div class="pw-photo__img"></div>{photo_b}</div></figure>
  <div class="pw-overlay" aria-hidden="true"></div>
  {mid_html}
  <div class="pw-fg">
    <header class="pw-head">
      <p class="pw-eyebrow"><span class="pw-eyebrow__ch">{ch}</span><span class="pw-eyebrow__date">{date}</span></p>
      <{title_tag} class="pw-title {title_class(s["title"])}">{title_html}</{title_tag}>
      <span class="pw-rule"></span>
    </header>
    {figs_html}
    <div class="pw-body">
      <div class="pw-text">
        <p class="pw-speech">{s["speech"]}</p>
        <p class="pw-colls"><span>Collocations</span> {s["colls"]}</p>
      </div>
      <ul class="pw-points" aria-label="Key points">{points}</ul>
    </div>
  </div>
  <p class="pw-credit" aria-hidden="true">Illustrative plate · swap in an archive photo</p>
</section>''')
    return "\n".join(out)


# A folded paper crane for the closing slide: a symbol of peace linked to Hiroshima.
CRANE = '''<svg class="pwm pwm--crane" viewBox="0 0 960 540" preserveAspectRatio="xMidYMid slice" role="img" aria-label="A folded paper crane above a calm sea.">
<g class="pw-crane" transform="translate(690 210)">
<polygon class="pw-crane__a" points="-150,40 0,-10 40,20 -40,70"/>
<polygon class="pw-crane__b" points="-40,70 40,20 120,40 10,100"/>
<polygon class="pw-crane__c" points="0,-10 -60,-110 20,-40"/>
<polygon class="pw-crane__d" points="-150,40 -190,-30 -120,20"/>
<polygon class="pw-crane__e" points="40,20 120,-60 90,30"/>
<polygon class="pw-crane__f" points="120,40 175,18 130,68"/>
<polygon class="pw-crane__g" points="0,-10 20,-40 70,-6 40,20"/>
</g>
<path class="pwm-axis" d="M0,400 H960" />
</svg>'''
