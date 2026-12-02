"""Pacific map geometry for the deck's mid-ground layer.

Reuses the hand-simplified coastlines and the Catmull-Rom spline helpers from
the design-system chart module (mapgeo_base.py, equirectangular projection).
Everything here returns SVG strings. Sizes are computed per viewBox so a line,
dot or label has the same on-screen size on every slide, however far the map is
zoomed (k = viewBox width / 960).
"""
from mapgeo_base import LAND, ISLES, xy, _path, _pts, spline, fractions

ASPECT = 9 / 16


FADE = (-423, -230)          # x range over which the land fades in: the hand-drawn coast starts at lon 60


def base_group():
    """The shared base map. Defined once in <defs>, drawn on every slide with <use>."""
    out = []
    for gid, (rgb, a) in {"fill": ("31,42,69", 0.74), "line": ("112,130,172", 0.62)}.items():
        out.append(
            f'<linearGradient id="pwm-fade-{gid}" gradientUnits="userSpaceOnUse" x1="{FADE[0]}" y1="0" x2="{FADE[1]}" y2="0">'
            f'<stop offset="0" stop-color="rgb({rgb})" stop-opacity="0"/>'
            f'<stop offset="1" stop-color="rgb({rgb})" stop-opacity="{a}"/></linearGradient>')
    out.append('<g id="pwm-base"><g class="pwm-grid">')
    for lon in range(-30, 351, 10):
        x = xy(lon, 0)[0]
        out.append(f'<path d="M{x:.0f},-800 V1500"/>')
    for lat in range(-90, 91, 10):
        y = xy(0, lat)[1]
        out.append(f'<path d="M-1600,{y:.0f} H2600"/>')
    out.append("</g>")
    ex, ey = xy(180, 0)[0], xy(0, 0)[1]
    out.append(f'<path class="pwm-axis" d="M-1600,{ey:.0f} H2600"/><path class="pwm-axis" d="M{ex:.0f},-800 V1500"/>')
    out.append('<g class="pwm-land">' + "".join(f'<path d="{_path(_pts(p))}"/>' for p in LAND) + "</g>")
    out.append('<g class="pwm-isle">' + "".join(
        f'<circle cx="{xy(a, b)[0]:.1f}" cy="{xy(a, b)[1]:.1f}" r="{r}"/>' for a, b, r in ISLES) + "</g>")
    out.append("</g>")
    return "".join(out)


class Route:
    """A smooth route through lon/lat waypoints, drawn with stroke-dashoffset."""

    def __init__(self, waypoints, kind="axis", faint=False):
        self.d, segments = spline(waypoints)
        self.fr = fractions(segments)            # share of the length reached at each waypoint
        self.kind = kind
        self.faint = faint

    def svg(self, k):
        cls = f"pwm-route pwm-route--{self.kind}" + (" pwm-route--faint" if self.faint else "")
        w = 4.2 * k
        return (f'<path class="pwm-glow pwm-route--{self.kind}" d="{self.d}" pathLength="1" '
                f'stroke-width="{w * 3.4:.2f}" data-route/>'
                f'<path class="{cls}" d="{self.d}" pathLength="1" stroke-width="{w:.2f}" data-route/>')


def marker(lon, lat, name, date="", at=0.0, where="r", kind="allied", minor=False, k=1.0, nudge=(0, 0)):
    """A map marker. The label sits beside the ring ('r' right, 'l' left) or above ('a') or below ('b') it.

    `at` (0..1) is when along the slide's route timeline it lights up. Offsets are in k units
    (1k = 2.16 px on a 1080p screen), so a ring and its label keep their size at every zoom;
    `nudge` moves the label by a few k.
    """
    x, y = xy(lon, lat)
    ring = 7 if minor else 10
    fs, fd, row, gap = (14.5 if minor else 17), 12.5, 18, 5
    two = bool(name and date)
    if where in ("r", "l"):
        dx, anchor = (ring + 6) * (1 if where == "r" else -1), "start" if where == "r" else "end"
        dy = -3 if two else 0.36 * fs
    elif where == "a":
        dx, anchor, dy = 0, "middle", -(ring + gap) - (row if two else 0)
    else:
        dx, anchor, dy = 0, "middle", ring + gap + 0.74 * fs
    dx, dy = (dx + nudge[0]) * k, (dy + nudge[1]) * k
    cls = f"pwm-mark pwm-mark--{kind}" + (" pwm-mark--minor" if minor else "")
    parts = [f'<g class="{cls}" transform="translate({x:.1f} {y:.1f})" data-at="{at:.3f}">',
             f'<circle class="pwm-ring" r="{ring * k:.2f}" stroke-width="{1.6 * k:.2f}"/>',
             f'<circle class="pwm-dot" r="{(3.6 if minor else 5) * k:.2f}"/>']
    if name:
        parts.append(f'<text class="pwm-lbl" x="{dx:.1f}" y="{dy:.1f}" text-anchor="{anchor}" '
                     f'style="font-size:{fs * k:.2f}px">{name}</text>')
    if date:
        parts.append(f'<text class="pwm-date" x="{dx:.1f}" y="{dy + (row * k if name else 0):.1f}" text-anchor="{anchor}" '
                     f'style="font-size:{fd * k:.2f}px">{date}</text>')
    parts.append("</g>")
    return "".join(parts)


def chart(view, routes=(), marks=(), label=""):
    """One slide's map. `view` = (x, y, width) in projected units; height follows 16:9.

    `routes` are Route objects; `marks` are callables taking k, so markers can be
    declared before the zoom is known.
    """
    x, y, w = view
    h = w * ASPECT
    k = w / 960.0
    inner = "".join(r.svg(k) for r in routes) + "".join(m(k) for m in marks)
    return (f'<svg class="pwm" viewBox="{x:g} {y:g} {w:g} {h:g}" preserveAspectRatio="xMidYMid slice" '
            f'role="img" aria-label="{label}"><use href="#pwm-base"/>{inner}</svg>')


# ---------------------------------------------------------------- placing a map on the 1920x1080 screen
SCREEN_W, SCREEN_H = 1920, 1080
BLEED = 0.04          # .pw-mid reaches 4 % past the slide on every side (styles.css), so the SVG is scaled by 1.08


def place(anchor, frac, s):
    """The view (x, y, w) that puts lon/lat `anchor` at `frac` = (fx, fy) of the slide, at s screen px per map unit.

    The SVG covers the slide plus its bleed, so one map unit is s px on screen, ring and label sizes
    are s-independent, and the viewBox is 1.08 * 1920 / s units wide.
    """
    ax, ay = xy(*anchor)
    return (ax - (frac[0] + BLEED) * SCREEN_W / s, ay - (frac[1] + BLEED) * SCREEN_H / s,
            SCREEN_W * (1 + 2 * BLEED) / s)


def fit(a, fa, b, fb_x):
    """Like place(), with the zoom chosen so that lon/lat `b` lands at x = fb_x of the slide."""
    s = (fb_x - fa[0]) * SCREEN_W / (xy(*b)[0] - xy(*a)[0])
    return place(a, fa, s)


def screen_of(view, lon, lat):
    """Where lon/lat falls on the slide, as fractions (the inverse of place())."""
    x, y, w = view
    s = SCREEN_W * (1 + 2 * BLEED) / w
    px, py = xy(lon, lat)
    return ((px - x) * s / SCREEN_W - BLEED, (py - y) * s / SCREEN_H - BLEED)


def M(lon, lat, name, date="", at=0.0, where="r", kind="allied", minor=False, nudge=(0, 0)):
    """A marker waiting for its zoom (see chart())."""
    return lambda k: marker(lon, lat, name, date, at=at, where=where, kind=kind, minor=minor, k=k, nudge=nudge)


# ---------------------------------------------------------------- per-slide maps
# Every map is placed in the part of its slide the copy leaves free: normally the right-middle,
# below the figures and above the points, or the band between the headline and the speech.
# tests/test_layout.py measures the result in a real browser.
def make_maps():
    maps = {}
    PH = (202.05, 21.4)
    TOKYO = (139.7, 35.7)
    HITOKAPPU = (147.8, 45.0)

    # 1  cover: a red line grows from Japan to Hawaii, under the headline
    line = Route([TOKYO, (158, 40.2), (180, 38.5), (195, 30.5), PH], "axis")
    maps["cover"] = chart(fit(TOKYO, (0.10, 0.58), PH, 0.59), [line], [
        M(*TOKYO, "Tokyo", at=0.0, where="b", kind="axis"),
        M(*PH, "Hawaii", at=0.97, where="b"),
    ], "Chart of the Pacific: a red line grows from Japan to Hawaii.")

    # 2  background: Japan's reach, step by step
    steps = [Route([TOKYO, (131.5, 30.8), (124.5, 26.5), (121.0, 23.7)], "axis"),
             Route([TOKYO, (133.5, 36.8), (127.0, 37.6)], "axis"),
             Route([(127.0, 37.6), (125.5, 40.2), (123.4, 41.8)], "axis"),
             Route([(123.4, 41.8), (119.5, 40.3), (116.4, 39.9)], "axis")]
    maps["background"] = chart(place(TOKYO, (0.85, 0.375), 1.7), steps, [
        M(*TOKYO, "Tokyo", at=0.0, where="r", kind="axis"),
        M(121.0, 23.7, "Taiwan", at=0.26, where="l", kind="axis"),
        M(127.0, 37.6, "Korea", at=0.48, where="r", kind="axis"),
        M(123.4, 41.8, "Manchuria", at=0.72, where="r", kind="axis"),
        M(116.4, 39.9, "China", at=0.96, where="l", kind="axis"),
    ], "Map of East Asia: Japanese control spreads to Taiwan, Korea, Manchuria and China.")

    # 3  ultimatum: a fleet already sailing from Hitokappu Bay
    fleet = Route([HITOKAPPU, (155, 43.0), (165, 42.2), (176, 42.6)], "axis")
    maps["ultimatum"] = chart(place(TOKYO, (0.56, 0.50), 2.0), [fleet], [
        M(*TOKYO, "Tokyo", at=0.0, where="r", kind="axis", minor=True),
        M(*HITOKAPPU, "Hitokappu Bay", "26 Nov", at=0.0, where="l", kind="axis"),
    ], "Map of Japan and the Kuril Islands: a fleet leaves Hitokappu Bay.")

    # 4  pearl harbor: the carrier route and the strike
    carriers = Route([HITOKAPPU, (155, 43.0), (165, 42.2), (176, 42.6), (187, 41.4), (195, 37.5),
                      (200.4, 31.5), (202.0, 26.2)], "axis")
    strike = Route([(202.0, 26.2), (202.05, 21.5)], "axis")
    maps["pearl-harbor"] = chart(place(HITOKAPPU, (0.40, 0.27), 1.45), [carriers, strike], [
        M(*HITOKAPPU, "Hitokappu Bay", "26 Nov", at=0.0, where="b", kind="axis"),
        M(182.6, 28.2, "Midway", at=0.0, where="b", minor=True),
        M(202.0, 26.2, "Launch point", "7 Dec", at=0.88, where="a", kind="axis"),
        M(*PH, "Pearl Harbor", at=0.99, where="l"),
    ], "Chart of the North Pacific: a carrier force sails east, turns south and strikes Pearl Harbor.")

    # 5  battles: Pearl Harbor -> Midway -> Iwo Jima -> Okinawa, along the band under the headline
    path = Route([PH, (192, 25.2), (182.6, 28.2), (168, 27.0), (155, 25.6), (141.3, 24.8), (134, 25.4), (127.9, 26.3)], "allied")
    f = path.fr
    maps["battles"] = chart(fit((127.9, 26.3), (0.20, 0.46), PH, 0.87), [path], [
        M(*PH, "Pearl Harbor", at=0.0, where="b", minor=True),
        M(182.6, 28.2, "Midway", "June 1942", at=f[2], where="a"),
        M(141.3, 24.8, "Iwo Jima", at=f[5], where="r"),
        M(127.9, 26.3, "Okinawa", at=f[7] * 0.995, where="l"),
    ], "Chart of the Pacific: the attack route runs from Pearl Harbor through Midway and Iwo Jima to Okinawa.")

    # 6  island hopping: the Allied drives
    reach = Route([(168.5, 30.0), (167.5, 24.0), (174.5, 9.0), (176.0, -1.5), (167.0, -9.0), (160.5, -12.0),
                   (152.0, -9.0), (147.0, -8.2), (141.0, -9.8), (130.0, -11.2), (119.0, -11.2), (105.0, -8.8), (97.0, -4.0)],
                  "axis", faint=True)
    central = Route([(202.0, 21.4), (186.0, 9.0), (173.0, 1.4), (167.7, 9.0), (156.0, 12.5), (145.7, 15.1), (141.3, 24.8),
                     (127.9, 26.3)], "allied")
    southwest = Route([(148.3, -8.8), (147.0, -6.7), (140.7, -2.5), (136.0, -0.9), (128.4, 2.2), (125.0, 11.0), (120.3, 16.1)], "allied")
    south = Route([(160.0, -9.4), (155.2, -6.4)], "allied")
    c = central.fr
    maps["island-hopping"] = chart(place((127.9, 26.3), (0.47, 0.29), 0.85), [reach, south, central, southwest], [
        M(160.0, -9.4, "Guadalcanal", at=0.18, where="a", nudge=(10, 0)),
        M(173.0, 1.4, "Tarawa", at=0.1 + 0.8 * c[2], where="r"),
        M(145.7, 15.1, "Saipan", at=0.1 + 0.8 * c[5], where="r"),
        M(141.3, 24.8, "Iwo Jima", at=0.1 + 0.8 * c[6], where="r", minor=True),
        M(127.9, 26.3, "Okinawa", at=0.1 + 0.8 * c[7], where="l"),
    ], "Chart of the Pacific: Allied drives advance island by island toward Japan.")

    # 7  atrocities and resistance (no routes; markers appear one by one)
    maps["atrocities"] = chart(place((118.8, 32.05), (0.74, 0.275), 1.8), [], [
        M(118.8, 32.05, "Nanjing", "1937–38", at=0.10, where="r", kind="axis", nudge=(0, 4)),
        M(120.45, 14.5, "Bataan", "1942", at=0.45, where="l", kind="axis"),
        M(121.0, 15.6, "Cabanatuan", "Jan 1945", at=0.80, where="r"),
    ], "Map of East Asia and the Philippines: Nanjing, Bataan and Cabanatuan.")

    # 8  civilians and occupation
    maps["civilians"] = chart(place(TOKYO, (0.75, 0.295), 1.0), [], [
        M(*TOKYO, "Tokyo", "Mar 1945", at=0.15, where="r", kind="axis"),
        M(125.0, 11.0, "Leyte", "Oct 1944", at=0.70, where="a"),
    ], "Map of Japan and the Philippines: Tokyo and Leyte.")

    # 9  Potsdam: two cities, then the clock runs out
    maps["potsdam"] = chart(place((132.46, 34.39), (0.66, 0.40), 4.0), [], [
        M(132.46, 34.39, "Hiroshima", "6 Aug", at=0.20, where="r", kind="axis"),
        M(129.87, 32.75, "Nagasaki", "9 Aug", at=0.70, where="l", kind="axis"),
    ], "Map of Japan: Hiroshima and Nagasaki.")

    # 10 surrender: Tokyo Bay
    maps["surrender"] = chart(place((139.8, 35.4), (0.70, 0.40), 3.0), [], [
        M(139.8, 35.4, "Tokyo Bay", "2 Sep 1945", at=0.30, where="r"),
    ], "Map of Japan: Tokyo Bay.")

    # 11 outcome: occupied Japan
    maps["outcome"] = chart(place(TOKYO, (0.72, 0.42), 2.4), [], [
        M(*TOKYO, "Tokyo", "Occupied 1945–1952", at=0.25, where="r"),
    ], "Map of Japan: the occupation lasts until 1952.")
    return maps
