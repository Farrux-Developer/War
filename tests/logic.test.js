'use strict';
// Unit tests for src/logic.js. Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/logic.js');

/** Minimal fake clock: setTimer/clearTimer/now driven by tick(ms). */
function fakeClock() {
  let t = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => t,
    setTimer(fn, ms) { const id = nextId++; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimer(id) { timers.delete(id); },
    active: () => timers.size,
    tick(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const [id, tm] of timers) if (tm.at <= end && (!best || tm.at < best.tm.at)) best = { id, tm };
        if (!best) break;
        timers.delete(best.id);
        t = best.tm.at;
        best.tm.fn();
      }
      t = end;
    },
  };
}

function makeController(durations, opts) {
  opts = opts || {};
  const clock = fakeClock();
  const log = { index: 0, advances: 0, armed: [], paused: [], stopped: 0 };
  const total = durations.length;
  let ctl;
  ctl = L.createAutoSlide({
    getDurations: () => durations,
    getIndex: () => log.index,
    advance: () => {
      log.advances++;
      log.index = (log.index + 1) % total;          // loop after the last slide
      if (opts.advanceRestarts) ctl.restart();       // the app's goTo() re-arms by itself
    },
    onArm: (i, ms) => log.armed.push([i, ms]),
    onPause: (el, ms) => log.paused.push([el, ms]),
    onStop: () => log.stopped++,
    setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now,
  });
  return { ctl, clock, log };
}

test('SLIDE_DURATIONS: 12 values inside the ranges required by the brief', () => {
  const d = L.SLIDE_DURATIONS;
  assert.equal(d.length, 12);
  assert.ok(d.every((v) => Number.isInteger(v) && v >= 6000 && v <= 22000));
  assert.ok(d[0] >= 6000 && d[0] <= 10000, 'title slide 6-10 s');
  assert.ok(d[11] >= 6000 && d[11] <= 10000, 'closing slide 6-10 s');
  for (const i of [3, 4, 5, 8, 9]) assert.ok(d[i] >= 18000 && d[i] <= 22000, `slide ${i + 1} is a battle or key event: 18-22 s`);
  for (const i of [1, 2, 6, 7, 10]) assert.ok(d[i] >= 14000 && d[i] <= 16000, `slide ${i + 1} is ordinary: 14-16 s`);
});

test('auto-slide advances after each slide\'s own duration', () => {
  const { ctl, clock, log } = makeController([1000, 2000, 3000]);
  ctl.start();
  clock.tick(999);
  assert.equal(log.advances, 0);
  clock.tick(1);
  assert.equal(log.advances, 1, 'slide 1 lasts 1000 ms');
  clock.tick(1999);
  assert.equal(log.advances, 1);
  clock.tick(1);
  assert.equal(log.advances, 2, 'slide 2 lasts 2000 ms');
  assert.deepEqual(log.armed.map((a) => a[1]), [1000, 2000, 3000]);
});

test('auto-slide loops back to the first slide after the last one', () => {
  const { ctl, clock, log } = makeController([100, 100, 100]);
  ctl.start();
  clock.tick(100 * 3);
  assert.equal(log.index, 0, 'three advances wrap 0 -> 1 -> 2 -> 0');
  clock.tick(100);
  assert.equal(log.index, 1, 'and it keeps going');
});

test('never more than one timer, even when start/restart are spammed', () => {
  const { ctl, clock } = makeController([1000, 1000]);
  ctl.start();
  ctl.start();
  ctl.restart();
  ctl.restart();
  assert.equal(clock.active(), 1);
  clock.tick(1000);
  assert.equal(clock.active(), 1);
});

test('advance() that re-arms by itself does not create a second timer', () => {
  const { ctl, clock, log } = makeController([500, 500, 500], { advanceRestarts: true });
  ctl.start();
  clock.tick(500);
  assert.equal(clock.active(), 1);
  assert.equal(log.armed.length, 2, 'armed once at start, once by restart, no extra arm by the tick');
  clock.tick(500);
  assert.equal(clock.active(), 1);
});

test('restart() starts the current slide from zero', () => {
  const { ctl, clock, log } = makeController([1000, 1000]);
  ctl.start();
  clock.tick(900);
  ctl.restart();                       // manual action at 900 ms
  clock.tick(900);
  assert.equal(log.advances, 0, 'old deadline is gone');
  clock.tick(100);
  assert.equal(log.advances, 1, 'new deadline is 1000 ms after the manual action');
});

test('pause freezes the timer and reports the elapsed time', () => {
  const { ctl, clock, log } = makeController([1000, 1000]);
  ctl.start();
  clock.tick(400);
  ctl.pause();
  assert.deepEqual(log.paused.at(-1), [400, 1000]);
  assert.equal(clock.active(), 0);
  assert.ok(ctl.isPaused());
  clock.tick(5000);
  assert.equal(log.advances, 0, 'nothing happens while paused');
});

test('resume restarts the slide from zero', () => {
  const { ctl, clock, log } = makeController([1000, 1000]);
  ctl.start();
  clock.tick(700);
  ctl.pause();
  clock.tick(10000);
  ctl.resume();
  assert.ok(!ctl.isPaused());
  clock.tick(999);
  assert.equal(log.advances, 0);
  clock.tick(1);
  assert.equal(log.advances, 1, 'full duration after resume, not the 300 ms that were left');
});

test('manual restart while paused keeps the pause and resets the bar to zero', () => {
  const { ctl, clock, log } = makeController([1000, 1000]);
  ctl.start();
  clock.tick(600);
  ctl.pause();
  ctl.restart();
  assert.deepEqual(log.paused.at(-1), [0, 1000]);
  assert.equal(clock.active(), 0);
  assert.ok(ctl.isPaused());
});

test('stop() clears the timer and leaves no pause behind', () => {
  const { ctl, clock, log } = makeController([1000]);
  ctl.start();
  ctl.pause();
  ctl.stop();
  assert.equal(clock.active(), 0);
  assert.ok(!ctl.isPaused());
  assert.ok(!ctl.isEnabled());
  assert.equal(log.stopped, 1);
  ctl.restart();                       // ignored while disabled
  assert.equal(clock.active(), 0);
});

test('missing or invalid duration falls back to the 8 s default', () => {
  const { ctl, log } = makeController([undefined, -5, NaN]);
  ctl.start();
  assert.equal(log.armed[0][1], L.DEFAULT_MS);
  assert.equal(L.DEFAULT_MS, 8000);
});

test('autoDurationsFromWords = words x 160 ms + 3000 ms', () => {
  assert.deepEqual(L.autoDurationsFromWords(['one two three', 'a b c d e f g h i j']), [3480, 4600]);
  assert.deepEqual(L.autoDurationsFromWords(['<b>bold</b> word']), [3320], 'markup is not counted');
  assert.equal(L.countWords('  spaced   out  '), 2);
});

/* ------------------------------------------------------------------ keys */

const key = (k, extra) => Object.assign({ key: k, code: '', keyCode: 0 }, extra || {});

test('keyAction: navigation keys', () => {
  for (const k of ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']) assert.equal(L.keyAction(key(k)), 'next', k);
  for (const k of ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']) assert.equal(L.keyAction(key(k)), 'prev', k);
  assert.equal(L.keyAction(key('Home')), 'first');
  assert.equal(L.keyAction(key('End')), 'last');
});

test('keyAction: A pauses and F goes fullscreen, in Latin and Russian layouts', () => {
  assert.equal(L.keyAction(key('a')), 'pause');
  assert.equal(L.keyAction(key('A', { shiftKey: true })), 'pause');
  assert.equal(L.keyAction(key('ф', { code: 'KeyA' })), 'pause', 'Russian layout, same physical key');
  assert.equal(L.keyAction(key('Ф', { code: 'KeyA' })), 'pause');
  assert.equal(L.keyAction(key('f')), 'fullscreen');
  assert.equal(L.keyAction(key('а', { code: 'KeyF' })), 'fullscreen');
  // Virtual keyboards and some TV browsers send no `code`, so the character itself must be enough.
  assert.equal(L.keyAction(key('ф')), 'pause');
  assert.equal(L.keyAction(key('Ф')), 'pause');
  assert.equal(L.keyAction(key('а')), 'fullscreen');
});

test('keyAction: R is the scroll-view key, ? opens help', () => {
  assert.equal(L.keyAction(key('r')), 'scroll-key');
  assert.equal(L.keyAction(key('к', { code: 'KeyR' })), 'scroll-key');
  assert.equal(L.keyAction(key('?', { code: 'Slash', shiftKey: true })), 'help');
  assert.equal(L.keyAction(key('?', { code: 'Digit7', shiftKey: true })), 'help', 'Russian layout types ? on Shift+7');
  assert.equal(L.keyAction(key('h')), 'help');
});

test('keyAction: modifier combos are left to the browser', () => {
  assert.equal(L.keyAction(key('r', { ctrlKey: true })), null, 'Ctrl+R is reload');
  assert.equal(L.keyAction(key('f', { metaKey: true })), null);
  assert.equal(L.keyAction(key('ArrowLeft', { altKey: true })), null, 'Alt+Left is browser back');
});

test('keyAction: Space/Enter on a focused button stay with the button', () => {
  assert.equal(L.keyAction(key(' '), { targetIsButton: true }), null);
  assert.equal(L.keyAction(key('Enter'), { targetIsButton: true }), null);
  assert.equal(L.keyAction(key('ArrowRight'), { targetIsButton: true }), 'next');
});

test('keyAction: Escape only matters while help is open', () => {
  assert.equal(L.keyAction(key('Escape')), null);
  assert.equal(L.keyAction(key('Escape'), { helpOpen: true }), 'escape');
});

test('keyAction: AZERTY and unknown layouts', () => {
  assert.equal(L.keyAction(key('q', { code: 'KeyA' })), null, 'AZERTY key printing q must not pause');
  assert.equal(L.keyAction(key('α', { code: 'KeyA' })), 'pause', 'Greek layout falls back to the physical key');
  assert.equal(L.keyAction(key('z')), null);
});

test('keyAction: TV remote keys', () => {
  assert.equal(L.keyAction(key('Unidentified', { keyCode: 415 })), 'play');
  assert.equal(L.keyAction(key('Unidentified', { keyCode: 19 })), 'hold');
  assert.equal(L.keyAction(key('MediaPlayPause')), 'pause');
  assert.equal(L.keyAction(key('MediaTrackNext')), 'next');
});

/* ----------------------------------------------------------------- wheel */

test('wheel: one deliberate step per gesture', () => {
  const w = L.createWheelStepper({ threshold: 40, lockMs: 800, quietMs: 120 });
  assert.equal(w.feed(10, 0), 0);
  assert.equal(w.feed(10, 20), 0);
  assert.equal(w.feed(25, 40), 1, 'accumulated 45 >= 40');
  assert.equal(w.feed(100, 100), 0, 'locked');
  assert.equal(w.feed(100, 700), 0, 'still locked');
});

test('wheel: trackpad inertia never triggers a second step', () => {
  const w = L.createWheelStepper({ threshold: 40, lockMs: 800, quietMs: 120 });
  assert.equal(w.feed(100, 0), 1);
  let steps = 0;
  for (let t = 50; t <= 2000; t += 50) steps += Math.abs(w.feed(8, t));   // inertia tail, events every 50 ms
  assert.equal(steps, 0);
  assert.equal(w.feed(100, 2400), 1, 'a fresh gesture after the tail went quiet works again');
});

test('wheel: scrolling up steps backward and tiny deltas are ignored', () => {
  const w = L.createWheelStepper();
  assert.equal(w.feed(-3, 0), 0);
  assert.equal(w.feed(-100, 1000), -1);
});

test('double key: second press inside the window counts', () => {
  const d = L.createDoubleKey(600);
  assert.equal(d.press(1000), false);
  assert.equal(d.press(1400), true);
  assert.equal(d.press(1500), false, 'counter resets after a double');
  assert.equal(d.press(2300), false, 'too slow');
});

/* ----------------------------------------------------------------- voice */

test('voice: English commands', () => {
  const cases = {
    'next': { type: 'next' }, 'next slide': { type: 'next' }, 'go forward': { type: 'next' },
    'back': { type: 'prev' }, 'previous slide': { type: 'prev' }, 'go back': { type: 'prev' },
    'pause': { type: 'pause' }, 'stop': { type: 'pause' },
    'play': { type: 'play' }, 'resume': { type: 'play' }, 'continue': { type: 'play' },
    'first slide': { type: 'first' }, 'start over': { type: 'first' },
    'last slide': { type: 'last' }, 'the end': { type: 'last' },
    'full screen': { type: 'fullscreen' }, 'fullscreen': { type: 'fullscreen' },
    'help': { type: 'help' }, 'scroll view': { type: 'scroll' },
    'manual mode': { type: 'mode', value: 'manual' }, 'auto': { type: 'mode', value: 'auto' },
    'slide five': { type: 'goto', value: 4 }, 'go to slide 12': { type: 'goto', value: 11 }, 'slide 1': { type: 'goto', value: 0 },
    'Pearl Harbor': { type: 'goto', value: 3 }, 'show me Midway': { type: 'goto', value: 4 },
    'take me to Potsdam': { type: 'goto', value: 8 }, 'surrender': { type: 'goto', value: 9 }, 'conclusion': { type: 'goto', value: 11 },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(L.parseVoiceCommand(said), want, said);
});

test('voice: Russian commands', () => {
  const cases = {
    'дальше': { type: 'next' }, 'следующий слайд': { type: 'next' }, 'вперёд': { type: 'next' },
    'назад': { type: 'prev' }, 'предыдущий': { type: 'prev' },
    'пауза': { type: 'pause' }, 'стоп': { type: 'pause' },
    'продолжить': { type: 'play' }, 'играть': { type: 'play' },
    'первый слайд': { type: 'first' }, 'сначала': { type: 'first' },
    'последний слайд': { type: 'last' }, 'конец': { type: 'last' },
    'полный экран': { type: 'fullscreen' }, 'справка': { type: 'help' }, 'режим прокрутки': { type: 'scroll' },
    'ручной режим': { type: 'mode', value: 'manual' }, 'авто': { type: 'mode', value: 'auto' },
    'слайд пять': { type: 'goto', value: 4 }, 'слайд 3': { type: 'goto', value: 2 }, 'слайд двенадцать': { type: 'goto', value: 11 },
    'Перл-Харбор': { type: 'goto', value: 3 }, 'потсдам': { type: 'goto', value: 8 }, 'капитуляция': { type: 'goto', value: 9 },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(L.parseVoiceCommand(said), want, said);
});

test('voice: chatter and out-of-range slides are ignored', () => {
  for (const said of ['', '   ', 'hello there', 'slide 13', 'slide 0', 'um', 'what time is it']) {
    assert.equal(L.parseVoiceCommand(said), null, JSON.stringify(said));
  }
});

/* ------------------------------------------------------------ misc maths */

test('formatCount: separators for big numbers only', () => {
  assert.equal(L.formatCount(120000, 'int'), '120,000');
  assert.equal(L.formatCount(2400.4, 'int'), '2,400');
  assert.equal(L.formatCount(999, 'int'), '999');
  assert.equal(L.formatCount(1941, 'year'), '1941');
  assert.equal(L.formatCount(7, 'plain'), '7');
});

test('playhead position stays inside its slide zone and round-trips', () => {
  const H = 1000;
  assert.equal(L.playheadPos(0, 0, H), 1);
  assert.equal(L.playheadPos(3, 1, H), 3 * H + H - 1);
  assert.equal(L.playheadPos(11, 2, H), 11 * H + H - 1, 'clamped');
  for (const s of [0, 0.25, 0.5, 1]) assert.ok(Math.abs(L.playheadFraction(5, L.playheadPos(5, s, H), H) - s) < 1e-9);
  assert.equal(L.playheadFraction(2, 0, H), 0, 'before the zone');
  assert.equal(L.playheadFraction(2, 99999, H), 1, 'after the zone');
});
