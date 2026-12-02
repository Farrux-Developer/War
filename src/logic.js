/* ===========================================================================
   THE PACIFIC WAR · deck logic
   Pure functions with no DOM access, so every rule can be unit-tested in Node
   (see tests/logic.test.js). The browser runtime (runtime.js) wires them up.
   =========================================================================== */

/* ───────────────────────────────────────────────────────────────────────────
   УМНЫЙ АВТОСЛАЙД · SMART AUTO-SLIDE

   Reveal.js умеет только один общий интервал (autoSlide), поэтому он отключён
   (autoSlide: 0), а переходами управляет собственный setTimeout: у каждого
   слайда своя длительность из SLIDE_DURATIONS.

   Правила:
   • Индекс текущего слайда читаем через Reveal.getIndices().h (функция getIndex).
   • После последнего слайда колода зацикливается: следующий слайд — первый.
   • Перед каждым новым запуском старый таймер снимается clearTimeout,
     поэтому двух таймеров одновременно не бывает.
   • Любое ручное действие (стрелки, пробел, Enter, клик мыши) вызывает
     restart(): отсчёт времени текущего слайда начинается заново с нуля.
   • Клавиша A (и русская Ф) ставит автослайд на паузу. При возобновлении
     отсчёт слайда тоже начинается с нуля.
   • Пока идёт пауза, ручные переходы работают, но таймер не запускается.
   ─────────────────────────────────────────────────────────────────────────── */

/** Длительность по умолчанию (мс): равномерный режим и запасное значение. */
const DEFAULT_MS = 8000;

/**
 * Длительность каждого слайда в миллисекундах.
 * Титульный и финальный слайды: 6–10 с. Битвы и ключевые события: 18–22 с.
 * Остальные слайды: 14–16 с.
 */
const SLIDE_DURATIONS = [
   9000,  //  1 · Cover — The Pacific War: America vs Japan (титульный слайд)
  15000,  //  2 · Background: Japan’s Rise to Power (обычный слайд)
  16000,  //  3 · Ultimatum and Diplomacy (обычный слайд)
  20000,  //  4 · Pearl Harbor (ключевое событие)
  22000,  //  5 · Major Battles: Midway, Iwo Jima, Okinawa (битвы)
  18000,  //  6 · Island Hopping (битвы)
  16000,  //  7 · Atrocities and Resistance (обычный слайд)
  15000,  //  8 · Civilians and Occupation (обычный слайд)
  20000,  //  9 · The Turning Point: Potsdam (ключевое событие)
  18000,  // 10 · Surrender (ключевое событие)
  14000,  // 11 · Outcome: Victory and Defeat (обычный слайд)
  10000,  // 12 · Conclusion: Lessons of the War (финальный слайд)
];

/** Число слов в тексте; разметка (<b>…</b>) не учитывается. */
function countWords(text) {
  return String(text).replace(/<[^>]+>/g, '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Необязательный режим: длительность считается из текста слайда.
 * Время = слов × 160 мс + 3000 мс (около 6 слов в секунду плюс пауза на картинку).
 * @param {string[]} texts тексты слайдов
 * @returns {number[]} миллисекунды
 */
function autoDurationsFromWords(texts) {
  return texts.map(function (t) { return countWords(t) * 160 + 3000; });
}

/**
 * Контроллер автослайда. Все зависимости передаются снаружи, поэтому его
 * можно проверить в Node с поддельными таймерами.
 *
 * @param {object}   deps
 * @param {function} deps.getDurations  () => number[]  длительности по слайдам, мс
 * @param {function} deps.getIndex      () => number    текущий слайд (Reveal.getIndices().h)
 * @param {function} deps.advance       () => void      перейти к следующему слайду (с зацикливанием)
 * @param {function} [deps.onArm]       (index, ms)        таймер взведён с нуля: запустить полосу времени
 * @param {function} [deps.onPause]     (elapsedMs, ms)    пауза: заморозить полосу, показать плашку
 * @param {function} [deps.onStop]      ()                 автослайд выключен (режим MANUAL или VOICE)
 * @param {function} [deps.setTimer]    (fn, ms) => id     по умолчанию setTimeout
 * @param {function} [deps.clearTimer]  (id) => void       по умолчанию clearTimeout
 * @param {function} [deps.now]         () => ms           по умолчанию Date.now
 */
function createAutoSlide(deps) {
  const getDurations = deps.getDurations;
  const getIndex = deps.getIndex;
  const advance = deps.advance;
  const onArm = deps.onArm || function () {};
  const onPause = deps.onPause || function () {};
  const onStop = deps.onStop || function () {};
  const setTimer = deps.setTimer || function (fn, ms) { return setTimeout(fn, ms); };
  const clearTimer = deps.clearTimer || function (id) { clearTimeout(id); };
  const now = deps.now || function () { return Date.now(); };

  let timer = null;      // id активного таймера или null
  let armedAt = 0;       // момент запуска текущего отсчёта
  let armedMs = 0;       // длительность текущего отсчёта
  let enabled = false;   // автослайд включён (режим AUTO)
  let paused = false;    // стоит на паузе

  /** Длительность текущего слайда; при ошибке в данных берём DEFAULT_MS. */
  function currentMs() {
    const v = getDurations()[getIndex()];
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : DEFAULT_MS;
  }

  /** Снять активный таймер. Вызывается перед каждым новым запуском. */
  function clear() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  /** Взвести таймер для текущего слайда с нуля. */
  function arm() {
    clear();                                   // два таймера одновременно невозможны
    armedMs = currentMs();
    armedAt = now();
    timer = setTimer(function tick() {
      timer = null;
      advance();                               // переход (после последнего слайда — на первый)
      if (enabled && !paused && timer === null) arm();   // если advance() не взвёл таймер сам
    }, armedMs);
    onArm(getIndex(), armedMs);
  }

  return {
    /** Включить автослайд (режим AUTO) и отсчитать текущий слайд с нуля. */
    start: function () { enabled = true; paused = false; arm(); },

    /** Ручное действие или смена слайда: отсчёт текущего слайда с нуля. */
    restart: function () {
      if (!enabled) return;
      if (paused) {            // на паузе таймер не запускаем, полоса времени встаёт на ноль
        clear();
        onPause(0, currentMs());
        return;
      }
      arm();
    },

    /** Пауза (клавиша A). Запоминает, сколько времени уже прошло. */
    pause: function () {
      if (!enabled || paused) return;
      paused = true;
      const elapsed = Math.min(Math.max(now() - armedAt, 0), armedMs);
      clear();
      onPause(elapsed, armedMs);
    },

    /** Снять паузу. Отсчёт слайда начинается с нуля. */
    resume: function () {
      if (!enabled || !paused) return;
      paused = false;
      arm();
    },

    toggle: function () { if (paused) this.resume(); else this.pause(); },

    /** Выключить автослайд (переход в MANUAL или VOICE). */
    stop: function () {
      enabled = false;
      paused = false;
      clear();
      onStop();
    },

    isEnabled: function () { return enabled; },
    isPaused: function () { return paused; },
    isArmed: function () { return timer !== null; },
    remaining: function () {
      return timer === null ? 0 : Math.max(armedMs - (now() - armedAt), 0);
    },
  };
}

/* ───────────────────────────────────────────────────────────────────────────
   Keyboard map · layout-agnostic (Latin, Russian, TV remotes)
   ─────────────────────────────────────────────────────────────────────────── */

const KEY_BY_CHAR = {
  ArrowRight: 'next', ArrowDown: 'next', PageDown: 'next', ' ': 'next', Spacebar: 'next', Enter: 'next',
  MediaTrackNext: 'next', MediaFastForward: 'next',
  ArrowLeft: 'prev', ArrowUp: 'prev', PageUp: 'prev', Backspace: 'prev',
  MediaTrackPrevious: 'prev', MediaRewind: 'prev',
  Home: 'first', End: 'last',
  a: 'pause', 'ф': 'pause', MediaPlayPause: 'pause', MediaPlay: 'play', MediaPause: 'hold', MediaStop: 'hold',
  f: 'fullscreen', 'а': 'fullscreen',
  r: 'scroll-key', 'к': 'scroll-key',
  h: 'help', 'р': 'help', '?': 'help', F1: 'help',
  m: 'mode', 'ь': 'mode',
  v: 'voice', 'м': 'voice',
  d: 'durations', 'в': 'durations',
  Escape: 'escape', GoBack: 'escape', BrowserBack: 'escape',
};

/** Physical-key fallback for layouts whose characters are not listed above. */
const KEY_BY_CODE = {
  KeyA: 'pause', KeyF: 'fullscreen', KeyR: 'scroll-key', KeyH: 'help', KeyM: 'mode', KeyV: 'voice', KeyD: 'durations',
};

/** Legacy keyCode values sent by smart-TV remotes. */
const KEY_BY_KEYCODE = { 415: 'play', 19: 'hold', 413: 'hold', 417: 'next', 412: 'prev', 10009: 'escape', 461: 'escape' };

/**
 * Translate a keydown event into a deck action.
 * @param {object} e   KeyboardEvent-like: key, code, keyCode, ctrlKey, metaKey, altKey
 * @param {object} [ctx] { targetIsButton, helpOpen }
 * @returns {string|null} next | prev | first | last | pause | play | hold | fullscreen |
 *                        scroll-key | help | mode | voice | durations | escape | null
 */
function keyAction(e, ctx) {
  ctx = ctx || {};
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const key = typeof e.key === 'string' ? e.key : '';
  let act = KEY_BY_CHAR[key] || KEY_BY_CHAR[key.toLowerCase()] || null;
  // A key that prints a non-Latin character we do not know (Greek, Hebrew…) falls back to its position.
  if (!act && key && !/^[a-z]$/i.test(key) && e.code) act = KEY_BY_CODE[e.code] || null;
  if (!act && e.keyCode) act = KEY_BY_KEYCODE[e.keyCode] || null;
  if (!act) return null;
  // Space and Enter on a focused button belong to the button itself.
  if (act === 'next' && ctx.targetIsButton && (key === ' ' || key === 'Spacebar' || key === 'Enter')) return null;
  if (act === 'escape' && !ctx.helpOpen) return null;
  return act;
}

/* ───────────────────────────────────────────────────────────────────────────
   Wheel navigation: one deliberate step per gesture
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Turns a stream of wheel deltas into discrete slide steps.
 * A step needs |sum of deltas| ≥ threshold, then the stepper locks for lockMs
 * and stays locked while trackpad inertia keeps producing events.
 */
function createWheelStepper(opts) {
  opts = opts || {};
  const threshold = opts.threshold || 40;
  const lockMs = opts.lockMs || 800;
  const quietMs = opts.quietMs || 120;
  let acc = 0;
  let lastT = -Infinity;
  let lockUntil = -Infinity;
  let tailUntil = -Infinity;
  return {
    /** @returns {number} 1 = next, -1 = previous, 0 = nothing */
    feed: function (dy, t) {
      if (t < lockUntil || t < tailUntil) {     // locked, or inertia is still arriving
        tailUntil = t + quietMs;
        acc = 0;
        lastT = t;
        return 0;
      }
      if (t - lastT > quietMs * 2) acc = 0;     // a new gesture starts from zero
      lastT = t;
      acc += dy;
      if (Math.abs(acc) < threshold) return 0;
      const dir = acc > 0 ? 1 : -1;
      acc = 0;
      lockUntil = t + lockMs;
      tailUntil = t + quietMs;
      return dir;
    },
    reset: function () { acc = 0; lastT = lockUntil = tailUntil = -Infinity; },
  };
}

/** Detects a double press (R R) inside windowMs. */
function createDoubleKey(windowMs) {
  const win = windowMs || 600;
  let last = -Infinity;
  return {
    press: function (t) {
      if (t - last <= win) { last = -Infinity; return true; }
      last = t;
      return false;
    },
  };
}

/* ───────────────────────────────────────────────────────────────────────────
   Voice commands (English and Russian)
   ─────────────────────────────────────────────────────────────────────────── */

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12,
  'один': 1, 'одна': 1, 'первый': 1, 'два': 2, 'второй': 2, 'три': 3, 'третий': 3, 'четыре': 4, 'четвертый': 4,
  'пять': 5, 'пятый': 5, 'шесть': 6, 'шестой': 6, 'семь': 7, 'седьмой': 7, 'восемь': 8, 'восьмой': 8,
  'девять': 9, 'девятый': 9, 'десять': 10, 'десятый': 10, 'одиннадцать': 11, 'одиннадцатый': 11,
  'двенадцать': 12, 'двенадцатый': 12,
};

/** Chapter names, zero-based slide index first. Patterns run on text padded with spaces. */
const VOICE_CHAPTERS = [
  [0, / (?:title|cover|intro|introduction) | титул| обложк| заставк/],
  [1, / (?:background|rise to power) | предыстор| подъем | подъём /],
  [2, / (?:ultimatum|diplomacy|embargo|hull note) | ультиматум| дипломат| эмбарго/],
  [3, / pearl harbou?r | перл харбор| перл-харбор/],
  [4, / (?:midway|iwo jima|okinawa|battles?) | мидуэй| иводзим| окинав| битв/],
  [5, / (?:island hopping|islands?) | прыжк\S* по остров| остров/],
  [6, / (?:atrocities|resistance|nanjing|nanking|bataan) | зверств| сопротивлен| нанкин| батаан/],
  [7, / (?:civilians?|occupation|internment) | граждан| оккупац| интернир/],
  [8, / (?:potsdam|turning point|hiroshima|nagasaki) | потсдам| поворотн| хиросим| нагасак/],
  [9, / (?:surrender|capitulation) | капитуляц| сдач/],
  [10, / (?:outcome|victory|defeat|results?) | итог| результат| победа | поражен/],
  [11, / (?:conclusion|lessons?) | заключен| вывод| урок/],
];

/**
 * Parse a spoken phrase.
 * @returns {{type:string, value?:number|string}|null}
 *   type: goto(value = zero-based index) | next | prev | first | last | pause | play |
 *         fullscreen | help | scroll | mode(value = auto|manual) | null
 */
function parseVoiceCommand(raw) {
  if (!raw) return null;
  const s = ' ' + String(raw).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9\-]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (s.trim() === '') return null;

  // "slide five", "go to slide 5", "слайд пять"
  const g = / (?:slide|слайд[а-я]*) (?:number |no |номер )?([a-zа-я0-9]+) /.exec(s);
  if (g) {
    const n = /^\d+$/.test(g[1]) ? parseInt(g[1], 10) : NUMBER_WORDS[g[1]];
    if (n >= 1 && n <= 12) return { type: 'goto', value: n - 1 };
  }

  // Chapter names ("Pearl Harbor", "Potsdam", "капитуляция")
  for (let i = 0; i < VOICE_CHAPTERS.length; i++) {
    if (VOICE_CHAPTERS[i][1].test(s)) return { type: 'goto', value: VOICE_CHAPTERS[i][0] };
  }

  if (/ full ?screen | полн\S* экран| на весь экран/.test(s)) return { type: 'fullscreen' };
  if (/ (?:help|controls|commands) | справк| помощ| подсказ/.test(s)) return { type: 'help' };
  if (/ (?:scroll|overview) | прокрутк/.test(s)) return { type: 'scroll' };
  if (/ manual | ручн/.test(s)) return { type: 'mode', value: 'manual' };
  if (/ auto(?:matic|play)? | авто/.test(s)) return { type: 'mode', value: 'auto' };
  if (/ (?:first|beginning|start over|restart|from the start|home) | перв\S* слайд| начал| сначала| в начало/.test(s)) return { type: 'first' };
  if (/ (?:last|final|end) | послед| конец| в конец| финал/.test(s)) return { type: 'last' };
  if (/ (?:pause|stop|hold|freeze|wait) | пауз| стоп | останов| подожд| замри/.test(s)) return { type: 'pause' };
  if (/ (?:play|resume|continue|go on|keep going|unpause|start) | продолж| играть| воспроизв| возобнов| старт | поехали/.test(s)) return { type: 'play' };
  if (/ (?:next|forward|advance|skip|onward) | след| дальше| вперед| далее/.test(s)) return { type: 'next' };
  if (/ (?:back|previous|prev|backward|rewind) | назад| предыдущ| верни/.test(s)) return { type: 'prev' };
  return null;
}

/** Format a counter value. Years and dates stay plain, large numbers get separators. */
function formatCount(value, kind) {
  const n = Math.round(value);
  if (kind !== 'int') return String(n);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Slide index → playhead position inside the scroll proxy (H virtual px per slide). */
function playheadPos(index, s, H) {
  const t = s < 0 ? 0 : s > 1 ? 1 : s;
  return index * H + 1 + t * (H - 2);
}

/** Inverse of playheadPos: how far through slide `index` the playhead is, 0..1. */
function playheadFraction(index, pos, H) {
  const s = (pos - (index * H + 1)) / (H - 2);
  return s < 0 ? 0 : s > 1 ? 1 : s;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_MS: DEFAULT_MS,
    SLIDE_DURATIONS: SLIDE_DURATIONS,
    countWords: countWords,
    autoDurationsFromWords: autoDurationsFromWords,
    createAutoSlide: createAutoSlide,
    keyAction: keyAction,
    createWheelStepper: createWheelStepper,
    createDoubleKey: createDoubleKey,
    parseVoiceCommand: parseVoiceCommand,
    formatCount: formatCount,
    playheadPos: playheadPos,
    playheadFraction: playheadFraction,
  };
}
