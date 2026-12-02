"""SVG plotting charts of the Pacific for the map slides.

Equirectangular projection. Coastlines are hand-simplified and routes are
approximate; the slides say so. Positions of places are real coordinates.
"""
import math

LON0, LAT0 = 105.0, 52.0
KX, KY = 9.4, 10.0                       # px per degree
VIEW_W, VIEW_H = 1081, 670


def xy(lon, lat):
    return ((lon - LON0) * KX, (LAT0 - lat) * KY)


def _pts(text):
    return [tuple(map(float, p.split(","))) for p in text.split()]


# lon,lat polygons (longitudes continue east past 180)
LAND = [
    # East Asian mainland, from the Arctic coast through Kamchatka and the Sea of Okhotsk
    """60,68 80,72 105,76 130,72 150,71 160,69.5 170,69.8 180,68.8 178,65 178,62.5 170,60.2 164,60 163,58 162,56.2
       160,54.5 158.6,52.9 157.6,51.5 156.65,50.9 156.4,54.5 156,57 159,59.5 163,61.5 160,61.8 156,61.2 151,59.4
       146,59.4 143,59.3 139,57.2 135,54.7 137.5,54 141.3,53.5 141.3,52 140.8,51.5 140.3,49.1 139.0,47.4 137.5,45.6 135.5,43.7 132.9,42.8 131.9,43.2 130.7,42.3
       129.8,41.8 128.2,40.0 127.5,39.2 128.5,38.4 129.4,37.0 129.4,35.5 129.0,35.1 127.7,34.8 126.5,34.4 126.4,35.9
       126.6,37.0 126.2,37.7 124.7,38.1 125.4,38.7 124.3,39.9 121.6,38.9 121.1,38.8 121.8,40.0 122.2,40.7 121.0,40.8
       119.6,39.9 117.7,39.0 118.0,38.2 119.0,37.5 119.9,37.1 120.8,37.8 121.6,37.5 122.7,37.4 121.0,36.6 120.3,36.1
       119.4,34.8 120.3,34.3 121.0,32.5 121.8,31.5 121.9,30.9 120.4,30.3 121.9,29.9 121.6,28.9 120.7,28.0 119.6,26.0
       118.1,24.5 116.7,23.4 114.2,22.4 113.5,22.2 110.4,21.3 110.2,20.3 109.7,21.4 108.0,21.6 106.7,20.8 105.7,18.8
       106.6,17.5 108.2,16.1 109.2,13.8 109.2,12.2 108.1,10.9 107.1,10.4 106.7,9.5 104.8,8.6 103.0,11.0 100.5,13.5
       99.5,9.0 103.5,1.4 101.0,2.5 98.0,8.0 96.0,16.0 88,22 60,22""",
    # Hokkaido
    """140.0,41.4 140.7,41.8 141.1,42.4 141.8,42.6 143.2,42.0 144.4,43.0 145.8,43.35 145.35,44.35 144.2,44.1 141.9,45.5
       141.6,45.3 141.7,44.0 141.2,43.2 140.4,43.35 139.85,42.45""",
    # Honshu
    """140.9,41.5 141.45,41.4 141.5,40.6 142.0,39.6 141.6,38.9 141.5,38.3 141.0,38.2 141.0,37.0 140.85,35.75 139.9,34.9
       139.8,35.6 139.65,35.2 139.1,35.25 138.85,34.6 138.5,34.95 138.2,34.6 137.0,34.65 136.85,35.05 136.5,34.6
       136.85,34.27 135.75,33.45 135.1,34.2 135.4,34.7 134.3,34.75 133.2,34.4 132.45,34.35 131.8,34.0 130.95,33.95
       131.4,34.4 132.65,35.4 133.3,35.55 134.2,35.55 135.35,35.55 136.05,35.7 136.7,36.7 137.35,37.5 137.05,36.85
       137.85,37.05 139.05,37.95 139.85,38.9 139.7,39.95 140.0,40.2 139.95,40.6 140.35,41.25 140.75,40.85 141.1,41.2""",
    # Shikoku
    """134.65,34.2 134.7,33.85 134.18,33.25 133.55,33.5 133.0,32.72 132.5,33.25 132.05,33.35 132.75,33.9 133.4,33.95 134.05,34.35""",
    # Kyushu
    """130.95,33.9 131.7,33.6 131.6,33.25 131.95,33.0 131.65,32.55 131.45,31.9 131.35,31.4 130.65,31.0 130.6,31.6
       130.3,31.25 130.2,32.0 130.5,32.45 130.25,32.6 129.75,32.65 129.65,33.35 130.4,33.65""",
    # Sakhalin
    """141.9,45.9 142.05,47.05 141.9,49.0 142.15,50.9 141.7,53.5 142.8,54.4 143.6,50.5 144.7,48.65 143.1,49.25 142.5,47.8
       143.5,46.75 143.4,46.05 142.75,46.65""",
    # Iturup and Kunashir
    """146.9,44.45 147.6,44.8 148.0,45.25 148.85,45.45 148.5,45.15 147.9,45.0 147.3,44.6""",
    """145.45,43.75 145.9,44.0 146.5,44.45 145.95,44.3""",
    # Taiwan
    """121.55,25.3 122.0,25.0 121.85,24.6 121.6,24.0 121.35,23.1 120.85,21.9 120.35,22.5 120.05,23.1 120.15,23.8 120.7,24.6 121.05,25.05""",
    # Hainan
    """108.7,19.2 109.7,20.05 110.5,20.05 111.0,19.6 110.5,18.7 109.5,18.2 108.7,18.5""",
    # Luzon
    """120.6,18.5 121.0,18.6 122.2,18.5 122.4,17.3 121.6,15.9 121.55,15.2 122.4,14.2 123.1,14.1 124.0,13.9 124.15,12.55
       123.2,13.1 122.6,13.3 122.55,13.9 121.3,13.65 120.65,13.85 120.65,14.2 120.95,14.6 120.45,14.45 120.1,14.8
       119.85,16.3 120.3,16.1 120.35,17.0""",
    # Samar, Leyte, Negros, Panay, Mindoro, Palawan, Cebu
    """124.3,12.55 125.35,12.3 125.7,11.2 125.0,11.1 124.85,11.75""",
    """124.4,11.45 125.0,11.35 125.25,10.3 124.9,10.1 124.75,10.9""",
    """122.9,10.9 123.45,10.95 123.2,9.2 122.5,9.8 122.4,10.4""",
    """121.9,11.8 122.8,11.6 123.15,11.15 122.55,10.65 121.95,10.4""",
    """120.35,13.5 121.2,13.45 121.55,12.35 120.95,12.2""",
    """117.15,8.35 118.4,9.4 119.5,10.45 119.7,11.35 119.1,10.5 117.9,9.2""",
    """123.35,9.5 123.75,10.2 124.05,11.2 123.55,10.4""",
    # Mindanao
    """122.05,6.9 123.0,7.75 123.75,8.1 124.65,8.5 125.2,8.9 125.5,9.8 126.3,8.9 126.55,7.3 125.8,7.3 125.65,6.9 125.35,5.6
       124.2,6.2 124.05,7.1 123.3,7.45""",
    # Borneo
    """109.0,1.5 109.7,2.0 111.3,2.7 113.0,3.2 114.0,4.6 115.0,5.0 116.05,6.0 116.85,6.95 117.65,6.5 118.1,5.85 119.25,5.2
       118.5,4.45 117.7,4.2 118.0,3.0 117.5,2.0 119.0,1.0 117.55,0.5 117.15,-0.5 116.65,-1.3 116.4,-2.4 116.0,-3.4
       114.6,-4.1 113.0,-3.2 111.5,-2.95 110.2,-2.9 110.0,-1.5 109.4,-0.8 109.0,0.4""",
    # Sulawesi
    """119.4,-5.6 120.4,-5.55 120.35,-3.0 120.95,-2.65 121.6,-4.7 122.6,-4.5 122.2,-3.5 121.05,-1.95 121.8,-1.9 123.4,-0.9
       121.7,-0.9 120.9,-1.4 120.1,-0.8 120.0,0.0 120.2,0.85 121.0,1.3 123.0,0.9 124.3,1.3 125.2,1.65 124.0,0.4 122.0,0.5
       120.5,0.45 119.8,-0.2 119.7,-0.9 119.35,-2.2 118.8,-2.75 119.4,-3.5 119.6,-4.35""",
    # New Guinea
    """131.0,-1.3 132.3,-0.4 134.1,-0.85 134.4,-2.2 135.0,-3.3 135.6,-3.35 136.4,-2.25 137.9,-1.5 139.0,-2.1 140.7,-2.5
       141.9,-3.0 143.6,-3.55 145.0,-4.35 145.8,-5.2 147.1,-5.95 147.6,-6.5 147.0,-6.75 147.9,-8.0 148.8,-9.1 150.0,-9.7
       150.85,-10.4 149.75,-10.35 148.1,-10.1 147.15,-9.45 146.0,-8.1 144.6,-7.6 143.4,-8.2 143.2,-9.05 141.0,-9.15
       139.3,-8.1 138.1,-8.35 137.9,-7.4 138.6,-6.55 137.2,-5.0 135.2,-4.45 133.65,-3.55 132.85,-4.05 132.0,-2.85
       133.7,-2.2 132.1,-2.25""",
    # New Britain, New Ireland, Bougainville
    """148.35,-5.6 149.0,-5.45 150.2,-5.5 151.3,-4.9 152.2,-4.2 152.35,-4.6 151.6,-5.55 150.0,-6.25 148.4,-5.9""",
    """150.75,-2.65 151.8,-3.1 152.95,-4.4 153.0,-4.8 152.4,-4.3 151.5,-3.4""",
    """154.65,-5.4 155.25,-5.7 155.95,-6.7 155.5,-6.85 154.85,-6.1""",
    # Solomons
    """156.45,-6.6 157.5,-7.35 157.25,-7.45 156.5,-6.85""",
    """158.0,-7.45 159.85,-8.45 159.5,-8.5 158.1,-7.75""",
    """157.2,-8.0 157.9,-8.5 157.6,-8.7""",
    """159.6,-9.3 160.05,-9.4 160.8,-9.8 160.35,-9.95 159.75,-9.75""",
    """160.6,-8.3 161.4,-9.5 161.15,-9.6 160.65,-8.8""",
    """161.3,-10.2 162.4,-10.75 161.9,-10.8""",
    # Java, Bali to Flores, Timor
    """105.2,-6.8 106.1,-5.9 106.8,-6.05 108.3,-6.3 108.65,-6.75 110.4,-6.95 111.0,-6.4 112.7,-7.2 114.4,-7.75 114.55,-8.75
       113.2,-8.3 110.0,-8.0 108.0,-7.8 106.4,-7.4""",
    """115.0,-8.1 115.7,-8.35 115.15,-8.8""",
    """116.05,-8.4 116.7,-8.4 116.55,-8.9 116.0,-8.75""",
    """116.8,-8.5 118.0,-8.15 119.0,-8.45 118.7,-8.8 117.0,-9.0""",
    """119.85,-8.4 121.4,-8.6 123.0,-8.2 122.7,-8.6 121.0,-8.9 119.9,-8.8""",
    """123.5,-10.35 124.45,-9.2 127.3,-8.35 126.8,-8.75 125.0,-9.7 123.7,-10.4""",
    # Sumatra edge and Bangka
    """95,6 99,3.5 103.5,-0.5 105.9,-2.9 105.9,-5.8 104.5,-5.9 101,-3.0 97,1.5""",
    """105.15,-1.85 106.05,-1.6 106.8,-2.95 106.3,-3.05 105.6,-2.4""",
    # Halmahera and Seram
    """127.45,0.9 127.9,2.15 128.05,1.2 128.75,1.5 128.1,0.6 128.45,-0.2 127.9,0.15 128.25,-0.85 127.7,-0.2""",
    """127.9,-3.1 129.0,-2.8 130.8,-3.75 129.6,-3.4""",
    # Australia
    """114.0,-22.0 116.7,-20.7 119.5,-20.0 122.2,-17.0 124.0,-16.0 125.0,-14.7 126.0,-14.0 127.3,-13.95 128.2,-14.8 129.4,-14.85 129.8,-13.55
       130.85,-12.45 131.5,-12.2 132.6,-12.05 132.2,-11.15 133.6,-11.8 135.9,-12.0 136.95,-12.3 136.0,-13.2 135.55,-14.9
       137.5,-16.2 139.3,-17.4 140.8,-17.4 141.6,-15.0 141.65,-12.9 142.15,-11.0 142.55,-10.7 142.9,-11.35 143.55,-12.6
       143.8,-14.4 145.3,-14.9 146.0,-18.0 149.5,-22.0 153.0,-25.5 153.6,-28.5 152.5,-32.5 150.0,-37.5 147.0,-38.0
       146.3,-39.1 143.5,-38.8 140.0,-37.6 138.5,-35.2 136.0,-34.8 134.0,-32.6 129.0,-31.6 124.0,-33.0 119.5,-34.4
       115.1,-34.4 115.7,-32.0 113.5,-26.0""",
    # Hawaii Island
    """204.15,20.27 205.15,19.52 204.35,18.92 204.0,19.65""",
]

# small islands as dots: lon, lat, radius
ISLES = [
    (149.9, 45.9, 3), (152.0, 47.0, 2), (153.2, 48.1, 2), (154.7, 49.4, 3), (155.8, 50.4, 4),
    (173.2, 52.4, 3), (177.5, 51.9, 3), (183.3, 51.9, 3), (187.0, 52.3, 3), (192.0, 53.0, 3),
    (138.3, 38.0, 3), (129.3, 28.3, 2.5), (127.9, 26.5, 3.5), (124.2, 24.4, 2.5), (128.3, 34.4, 2.5),
    (142.2, 27.1, 2), (141.3, 24.8, 2.5), (153.98, 24.3, 2), (166.65, 19.28, 2.5), (182.63, 28.2, 2.5),
    (200.45, 22.05, 4), (202.0, 21.47, 4.5), (202.95, 21.13, 2.5), (203.65, 20.8, 4),
    (144.8, 13.45, 3), (145.6, 15.1, 3), (134.5, 7.5, 2.5), (151.8, 7.42, 2.5), (158.2, 6.9, 2.5),
    (162.95, 5.3, 2), (167.7, 9.05, 2.5), (169.5, 8.7, 2), (171.4, 7.1, 2), (173.0, 1.4, 2.5), (172.9, 3.1, 2),
    (174.8, -0.7, 2), (176.1, -6.1, 2), (179.2, -8.5, 2), (166.9, -0.5, 2), (169.5, -0.9, 2),
    (167.2, -13.9, 3), (168.3, -15.0, 2), (188.2, -13.9, 3), (180.0, -16.6, 3),
]


def _path(poly, close=True):
    d = " ".join(f"{'M' if i == 0 else 'L'}{xy(*p)[0]:.1f},{xy(*p)[1]:.1f}" for i, p in enumerate(poly))
    return d + (" Z" if close else "")


# ---------- routes ----------

def spline(waypoints):
    """Smooth path through lon/lat waypoints (Catmull-Rom as cubic Beziers)."""
    p = [xy(*w) for w in waypoints]
    segments = []
    for i in range(len(p) - 1):
        p0, p1, p2, p3 = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        segments.append((p1, c1, c2, p2))
    d = f"M{p[0][0]:.1f},{p[0][1]:.1f}"
    for _, c1, c2, end in segments:
        d += f" C{c1[0]:.1f},{c1[1]:.1f} {c2[0]:.1f},{c2[1]:.1f} {end[0]:.1f},{end[1]:.1f}"
    return d, segments


def fractions(segments, samples=40):
    """Share of the path length reached at each waypoint."""
    lengths = [0.0]
    for p0, c1, c2, p3 in segments:
        last, total = p0, 0.0
        for k in range(1, samples + 1):
            t = k / samples
            u = 1 - t
            q = tuple(u ** 3 * p0[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t ** 3 * p3[j] for j in (0, 1))
            total += math.dist(last, q)
            last = q
        lengths.append(lengths[-1] + total)
    return [v / lengths[-1] for v in lengths]


def time_at_fraction(f, curve=(0.45, 0.05, 0.25, 1.0)):
    """Inverse of the draw easing: when (0..1) the line reaches fraction f."""
    x1, y1, x2, y2 = curve

    def at(a, b, s):
        return 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3

    lo, hi = 0.0, 1.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if at(y1, y2, mid) < f:
            lo = mid
        else:
            hi = mid
    return at(x1, x2, (lo + hi) / 2)


class Route:
    def __init__(self, waypoints, kind, delay, dur, head=False, extra=""):
        self.d, segments = spline(waypoints)
        self.fr = fractions(segments)
        self.kind, self.delay, self.dur, self.head, self.extra = kind, delay, dur, head, extra

    def reaches(self, index):
        """Milliseconds after the slide appears at which the line hits a waypoint."""
        return int(self.delay + self.dur * time_at_fraction(self.fr[index]))

    def svg(self):
        head = " data-head" if self.head else ""
        cls = f"pw-route pw-route--{self.kind}{' ' + self.extra if self.extra else ''}"
        return (f'<path class="{cls}" d="{self.d}" pathLength="1"{head} '
                f'style="--pw-delay:{self.delay}ms;--pw-dur:{self.dur}ms"/>')


def marker(lon, lat, name, date="", dx=12, dy=-4, anchor="start", kind="allied", delay=700, minor=False):
    x, y = xy(lon, lat)
    cls = "pw-marker" + (" pw-marker--axis" if kind == "axis" else "") + (" pw-marker--minor" if minor else "")
    out = [f'<g class="{cls}" transform="translate({x:.1f} {y:.1f})" style="--pw-delay:{delay}ms">',
           '<circle class="pw-marker__ring" r="9"/><circle class="pw-marker__dot" r="5"/>']
    if name:
        out.append(f'<text class="pw-marker__label" x="{dx}" y="{dy}" text-anchor="{anchor}">{name}</text>')
    if date:
        line = ' dy="1.08em"' if name else ""     # second line scales with the type
        out.append(f'<text class="pw-marker__date" x="{dx}" y="{dy}"{line} text-anchor="{anchor}">{date}</text>')
    out.append("</g>")
    return "".join(out)


def base():
    out = ['<g class="pw-map__grid">']
    for lon in range(60, 261, 10):
        x = xy(lon, 0)[0]
        out.append(f'<path d="M{x:.0f},-600 V1300"/>')
    for lat in range(-50, 81, 10):
        y = xy(0, lat)[1]
        out.append(f'<path d="M-800,{y:.0f} H1900"/>')
    out.append("</g>")
    ex = xy(180, 0)[0]
    ey = xy(0, 0)[1]
    out.append(f'<path class="pw-map__line" d="M-800,{ey:.0f} H1900"/><path class="pw-map__line" d="M{ex:.0f},-600 V1300"/>')
    out.append('<g class="pw-map__land">' + "".join(f'<path d="{_path(_pts(p))}"/>' for p in LAND) + "</g>")
    out.append('<g class="pw-map__isle">' + "".join(
        f'<circle cx="{xy(a, b)[0]:.1f}" cy="{xy(a, b)[1]:.1f}" r="{r}"/>' for a, b, r in ISLES) + "</g>")
    for lon, label in [(130, "130°E"), (150, "150°E"), (170, "170°E"), (190, "170°W")]:
        out.append(f'<text class="pw-map__degree" x="{xy(lon, 0)[0] + 5:.0f}" y="{VIEW_H - 8}">{label}</text>')
    for lat, label in [(40, "40°N"), (20, "20°N"), (0, "Equator")]:
        out.append(f'<text class="pw-map__degree" x="6" y="{xy(0, lat)[1] - 5:.0f}">{label}</text>')
    out.append(f'<text class="pw-map__degree" x="{ex + 6:.0f}" y="{VIEW_H - 8}">180°</text>')
    return "".join(out)


def _svg(inner, label, compact, width=VIEW_W):
    return (f'<svg class="pw-map__chart" viewBox="0 0 {width} {VIEW_H}" data-pw-compact-viewbox="{compact}" '
            f'role="img" aria-label="{label}">{base()}{inner}</svg>')


def route_chart():
    """The carrier force, 26 November to 7 December 1941."""
    carriers = Route([(147.8, 45.0), (155, 43.0), (165, 42.2), (176, 42.6), (187, 41.4), (195, 37.5), (200.4, 31.5),
                      (202.0, 26.2)], "axis", 900, 3600, head=True)
    strike = Route([(202.0, 26.2), (202.05, 21.5)], "axis", carriers.delay + carriers.dur + 150, 900,
                   extra="pw-route--march")
    sx, sy = xy(180, 12)
    inner = "".join([
        f'<text class="pw-map__sea" x="{sx - 150:.0f}" y="{sy:.0f}">PACIFIC OCEAN</text>',
        carriers.svg(), strike.svg(),
        marker(147.8, 45.0, "Hitokappu Bay", "26 Nov", dx=2, dy=-34, anchor="middle", kind="axis", delay=700),
        marker(139.7, 35.7, "Tokyo", "", dx=13, dy=16, kind="axis", delay=500, minor=True),
        marker(182.6, 28.2, "Midway", "", dx=0, dy=28, anchor="middle", delay=600, minor=True),
        marker(166.65, 19.3, "Wake", "", dx=0, dy=28, anchor="middle", delay=600, minor=True),
        marker(202.0, 26.2, "Launch point", "7 Dec", dx=15, dy=-6, kind="axis", delay=carriers.reaches(7)),
        marker(202.05, 21.4, "Pearl Harbor", "", dx=0, dy=34, anchor="middle", delay=strike.delay + strike.dur - 100),
    ])
    return _svg(inner, "Chart of the North Pacific. A Japanese carrier force sails east from Hitokappu Bay, turns south "
                       "and launches aircraft against Pearl Harbor.", "260 0 920 400", width=1105)


def hopping_chart():
    """Japan's reach in 1942 and the Allied drives of 1943 to 1945."""
    reach = Route([(176.5, 53.0), (171.0, 41.0), (167.5, 24.0), (174.5, 9.0), (176.0, -1.5), (167.0, -9.0),
                   (160.5, -12.0), (152.0, -9.0), (147.0, -8.2), (141.0, -9.8), (130.0, -11.2), (119.0, -11.2),
                   (105.0, -8.8), (97.0, -4.0)], "axis", 500, 2400, extra="pw-route--reach")
    central = Route([(202.0, 21.4), (186.0, 9.0), (173.0, 1.4), (167.7, 9.0), (156.0, 12.5), (145.7, 15.1),
                     (141.3, 24.8), (127.9, 26.3)], "allied", 2500, 4200, head=True)
    southwest = Route([(148.3, -8.8), (147.0, -6.7), (140.7, -2.5), (136.0, -0.9), (128.4, 2.2), (125.0, 11.0),
                       (120.3, 16.1)], "allied", 3100, 3800, head=True)
    south = Route([(160.0, -9.4), (155.2, -6.4)], "allied", 2700, 900, head=True)
    tx, ty = xy(154.0, 36.0)
    inner = "".join([
        reach.svg(),
        f'<g class="pw-marker" style="--pw-delay:2300ms"><text class="pw-map__note" x="{tx:.0f}" y="{ty:.0f}">Japan’s furthest reach, 1942</text></g>',
        south.svg(), central.svg(), southwest.svg(),
        marker(202.0, 21.4, "Hawaii", "", dx=0, dy=30, anchor="middle", delay=2300),
        marker(160.0, -9.4, "Guadalcanal", "Aug 1942", dx=13, dy=14, delay=2500),
        marker(173.0, 1.4, "Tarawa", "Nov 1943", dx=13, dy=6, delay=central.reaches(2)),
        marker(167.7, 9.0, "Kwajalein", "Feb 1944", dx=13, dy=-18, delay=central.reaches(3), minor=True),
        marker(145.7, 15.1, "Saipan", "Jun 1944", dx=12, dy=16, delay=central.reaches(5)),
        marker(141.3, 24.8, "Iwo Jima", "Feb 1945", dx=13, dy=-14, delay=central.reaches(6), minor=True),
        marker(127.9, 26.3, "Okinawa", "Apr 1945", dx=-13, dy=-14, anchor="end", delay=central.reaches(7)),
        marker(140.7, -2.5, "Hollandia", "Apr 1944", dx=-30, dy=26, anchor="middle", delay=southwest.reaches(2), minor=True),
        marker(125.0, 11.0, "Leyte", "Oct 1944", dx=13, dy=-4, delay=southwest.reaches(5), minor=True),
        marker(120.3, 16.1, "Luzon", "Jan 1945", dx=12, dy=-24, delay=southwest.reaches(6)),
        marker(152.2, -4.2, "Rabaul", "Bypassed", dx=-4, dy=-34, anchor="middle", kind="axis", delay=3600),
        marker(139.7, 35.7, "Tokyo", "", dx=13, dy=6, kind="axis", delay=900),
    ])
    return _svg(inner, "Chart of the Pacific. A red line marks Japan’s furthest reach in 1942. Allied routes advance from "
                       "Hawaii and from New Guinea toward Japan through Tarawa, Saipan, Leyte, Iwo Jima and Okinawa.",
                "40 130 960 540")
