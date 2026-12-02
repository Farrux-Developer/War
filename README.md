# The Pacific War: USA vs Japan, 1941–1945

A cinematic, self-playing presentation in a single HTML file. Twelve slides tell the
Pacific War in exactly 500 words, with every key collocation in bold, in a dark
war-documentary style: gold timeline, Ken Burns plates, staggered headlines, drawn
attack routes and counting figures. It is built for a TV: open it, go fullscreen and it
plays on its own and loops.

`index.html` is the deliverable. Everything else in the repository builds, tests or
deploys it.

## Run it

Open `index.html` in a current Chrome, Edge, Firefox or Safari. Libraries load from
jsDelivr and fonts from Google Fonts on the first visit.

- **Offline afterwards:** a service worker (`sw.js`) caches the page, the libraries and
  the fonts, so a second visit works without a network. Service workers only run over
  `https://` or `http://localhost`, so use the Vercel deployment (or any static server),
  not `file://`.
- **Local server:** `python3 -m http.server 8000`, then open <http://localhost:8000/>.
- **If the libraries cannot load**, the page falls back to a plain, readable stack of
  slides with a notice.

## Controls

Press `?` in the page for the same list.

| Action | Control |
| --- | --- |
| Next slide | `→` `↓` `Space` `Enter` `PgDn` |
| Previous slide | `←` `↑` `Backspace` `PgUp` |
| First / last slide | `Home` / `End` |
| Click | left edge = back, anywhere else = next |
| Wheel / swipe | one slide per gesture |
| Jump to a chapter | click the gold timeline |
| Pause / resume auto-slide | `A` (also `Ф` on a Russian layout) |
| Fullscreen | `F` |
| Scroll view | `R` `R` (press twice) |
| Mode: AUTO · MANUAL · VOICE | `M`, or the switcher top left |
| Voice on / off | `V` |
| Timing: smart · by word count · flat 8 s | `D` |
| Help | `?` or `H`, close with `Esc` |

**Voice** uses the browser's Web Speech API (Chrome or Edge, a microphone and an
internet connection). Say "next", "back", "slide five", "Pearl Harbor", "pause", "play" or
"fullscreen". Russian works too: «дальше», «назад», «слайд пять», «пауза».
If the microphone is denied the deck switches to MANUAL.

**Address options:** `?mode=manual` · `?smart=0` (flat 8 s per slide) · `?auto=10`
(flat 10 s) · `?start=5` · `?lite=1` or `?lite=0` (lighter effects on or off; the deck
switches them on by itself in TV browsers and on weak devices) · `?lang=ru` (voice
language) · `?nosw` (no service worker) · `?motion=full` (ignore the system's
reduced-motion setting).

## What is in the page

Eight scroll and entrance animations, all on `transform` and `opacity`:

1. **Scrubbed gold timeline**, 1941 → 1945, at the bottom (`scrub: 1`); each chapter is a button.
2. **Three parallax layers** per slide: photo (slowest), map (middle), text (fastest), as `yPercent` tweens.
3. **Reveal on enter**: eyebrow, headline words, speech, key points and collocations
   (`toggleActions: "play none none reverse"`).
4. **SVG route drawing** on the map slides (Pearl Harbor → Midway → Iwo Jima → Okinawa and others) with `stroke-dashoffset` scrubbed to the slide's progress.
5. **Counters** for dates and casualty figures (`gsap.fromTo` with `snap`).
6. **Progress bar** driven by a CSS scroll timeline (`animation-timeline`).
7. **Ken Burns** zoom (1 → 1.08) and a crossfade between plates.
8. **Lenis** smooth scroll feeding `ScrollTrigger.update()`.

The eight navigation methods: auto-slide, smart per-slide durations, wheel, keyboard,
voice, click, timeline jump and the scroll-view toggle.

### Timing

`SLIDE_DURATIONS` in `src/logic.js` gives each slide its own time: 6–10 s for the cover
and closing slides, 18–22 s for the battle and key-event slides, 14–16 s for the rest.
A manual move restarts the timer of the slide you land on. `A` pauses and resumes from
zero. A 3 px gold bar along the bottom edge shows how much of the slide has played.
`autoDurationsFromWords()` (words × 160 ms + 3 s) is available as the second timing
mode (`D`).

## Repository

| Path | What it is |
| --- | --- |
| `index.html` | The built, self-contained presentation (generated; do not edit by hand) |
| `sw.js` | Service worker for offline use, served next to `index.html` |
| `vercel.json` | Static deployment: copies `index.html` and `sw.js` to `public/`, sets headers |
| `src/` | Sources: `template.html`, `styles.css`, `runtime.js`, `logic.js`, `slides.py`, `mapgeo*.py`, `content/`, `assets/`, `build.py` |
| `tests/` | Node tests for the pure logic and the service worker; Python tests for the build and the layout |
| `design-system/` | The dark-documentary design system the deck is built on (CSS tokens, components, JS helpers) |

## Build and test

```sh
python3 src/build.py                 # regenerates index.html from src/
node --test tests/*.test.js          # auto-slide logic, keys, wheel, voice parser, service worker
python3 -m pytest tests -q           # structure, word count, offline cache list, map layout
```

The layout test needs Playwright and Chrome. It renders every slide at 1920×1080 and
checks that map labels stay on screen and clear of the text. It skips itself when Chrome
is missing. A test also fails when `index.html` is older than its sources.

## Deploy

`vercel.json` makes this a static Vercel project with no framework. Every push to the
default branch deploys; the page and `sw.js` are always revalidated so updates reach
players quickly.

## Notes

- The photographic plates are illustrative placeholders (each is labelled in the corner).
  Swap in archive photographs you have the right to use by replacing the files in
  `src/assets/plates/` and rebuilding.
- Coastlines are hand-simplified and routes are approximate; positions of places are real
  coordinates.
- Code comments are in English, except the Smart Auto-Slide module in `src/logic.js`,
  which has detailed Russian comments as the brief asked.
- Fonts: Bebas Neue, Oswald, Source Serif 4 and Stardos Stencil from Google Fonts. Until
  they load, the page uses fallback fonts, which are wider.
