'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../docs/assets/js/simulation-timeline.js'), 'utf8');
const names = ['net-energy-comparison', 'motor-1-torque', 'motor-2-torque', 'motor-3-torque'];
const files = ['fixed', 'random'].flatMap(group => names.map(name => `./assets/videos/${group}/${name}.mp4`));
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);

class Events {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  fire(type, values = {}) {
    const event = { type, target: this, ...values };
    for (const fn of [...(this.listeners.get(type) || [])]) fn(event);
  }
  get listenerCount() { return [...this.listeners.values()].reduce((sum, list) => sum + list.size, 0); }
}

class Element extends Events {
  constructor(tag, id = '') {
    super();
    this.tagName = tag.toUpperCase(); this.id = id;
    this.dataset = {}; this.attributes = new Map(); this.children = [];
    this.parentNode = null; this.parentElement = null; this.hidden = false;
    this.value = ''; this.disabled = false; this.textContent = '';
    this.style = { setProperty(key, value) { this[key] = value; } };
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) {
    this.children.push(child); child.parentNode = this; child.parentElement = this; return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null; child.parentElement = null; return child;
  }
  querySelector() { return null; }
  closest(selector) { return this.parentElement?.matchesSelector === selector ? this.parentElement : this.parentElement?.closest(selector) || null; }
}

function timeline(options = {}) {
  const trace = { videos: [], canvases: [], contexts: [], lookups: [], rootLookups: [], playCalls: 0, draws: [], maxRAF: 0 };
  const raf = new Map(), timers = new Map(), observers = [];
  let nextId = 0, clock = 0;
  const window = new Events(), document = new Events();
  const root = new Element('section', 'simulations');
  root.rect = { top: options.near ? 700 : 4000, bottom: options.near ? 2000 : 5200 };
  root.getBoundingClientRect = () => root.rect;
  const slider = new Element('input', 'simulation-time');
  const output = new Element('output', 'simulation-time-output');
  const status = new Element('p', 'simulation-time-status');
  slider.value = '77';
  const ids = { 'simulation-time': slider, 'simulation-time-output': output, 'simulation-time-status': status };
  root.querySelector = selector => { trace.rootLookups.push(selector); return ids[selector.slice(1)] || null; };
  const model = { value: '50', disabled: false, state: { wind: 0.5 }, untouched: true };
  const canvases = [], frames = [], cards = [], errors = [], fallbacks = [];

  class Canvas extends Element {
    constructor(index = null) {
      super('canvas'); this.index = index; this.width = options.width || 1920; this.height = options.height || 1080;
      this.frame = null; this.presentations = []; this.failNextDraw = false;
      this.context = {
        isContextLost: () => Boolean(this.contextLost),
        drawImage: (input, ...dimensions) => {
          if (this.failNextDraw || (input instanceof Video && input.failDraw)) {
            this.failNextDraw = false; throw Error('Fake draw failure');
          }
          if (this.width === 0 || this.height === 0) throw Error('Released surface');
          const image = input instanceof Video ? { source: input.getAttribute('src'), time: input.currentTime } : input.frame;
          if (!image) throw Error('No decoded frame');
          this.frame = { ...image };
          const record = { index: this.index, frame: this.frame, clock, dimensions };
          trace.draws.push(record);
          if (this.index !== null) this.presentations.push(record);
        }
      };
      trace.canvases.push(this); trace.contexts.push(this.context);
    }
    getContext(type, settings) {
      assert.equal(type, '2d'); assert.equal(settings.alpha, false);
      if (options.noCanvas && this.index === 0) return null;
      return this.context;
    }
  }

  class Video extends Element {
    constructor() {
      super('video'); this.index = trace.videos.length;
      this.paused = true; this.controls = true; this.autoplay = true;
      this.preload = ''; this.seeking = false; this.readyState = 0;
      this.duration = NaN; this.videoWidth = 0; this.videoHeight = 0;
      this.position = 0; this.seekTargets = []; this.loadCalls = 0; this.pauseCalls = 0;
      this.error = null; trace.videos.push(this);
    }
    get currentTime() { return this.position; }
    set currentTime(value) {
      this.seekTargets.push(value); this.position = value; this.seeking = true; this.readyState = 1;
    }
    pause() { this.paused = true; this.pauseCalls++; }
    play() { trace.playCalls++; throw Error('The timeline must never play videos'); }
    load() {
      this.loadCalls++;
      if (!this.getAttribute('src')) {
        this.fire('abort'); this.readyState = 0; this.fire('emptied');
      }
    }
    loaded(duration = options.duration || 20) {
      this.duration = duration; this.readyState = 2;
      this.videoWidth = 1920; this.videoHeight = 1080;
      this.fire('loadedmetadata'); this.fire('loadeddata');
    }
    metadata(duration = 20) { this.duration = duration; this.readyState = 1; this.fire('loadedmetadata'); }
    finishSeek(readyState = 2, event = 'seeked') { this.seeking = false; this.readyState = readyState; this.fire(event); }
  }

  for (let i = 0; i < (options.count ?? 8); i++) {
    const card = new Element('figure'); card.matchesSelector = '.simulation-card';
    const frame = new Element('div'); frame.matchesSelector = '.simulation-frame';
    const canvas = new Canvas(i); canvas.dataset.videoSrc = files[i];
    const fallback = new Element('img'); fallback.dataset.source = files[i]?.replace('.mp4', '-start.webp');
    const error = new Element('p'); error.hidden = true;
    card.querySelector = selector => selector === '.simulation-chart-error' ? error : null;
    root.appendChild(card); card.appendChild(frame); frame.appendChild(fallback); frame.appendChild(canvas); card.appendChild(error);
    canvases.push(canvas); frames.push(frame); cards.push(card); errors.push(error); fallbacks.push(fallback);
  }
  if (options.duplicate) canvases[7].dataset.videoSrc = files[0];
  if (options.invalidSource) canvases[0].dataset.videoSrc = 'https://example.invalid/video.mp4';
  root.querySelectorAll = selector => { assert.equal(selector, 'canvas.simulation-chart'); return canvases; };
  document.readyState = options.domLoading ? 'loading' : 'complete';
  document.hidden = false;
  document.documentElement = { clientHeight: 900 };
  document.getElementById = id => { trace.lookups.push(id); assert.equal(id, 'simulations', 'The timeline must not access the 3D viewer'); return options.noRoot ? null : root; };
  document.createElement = tag => { if (tag === 'video') return new Video(); if (tag === 'canvas') return new Canvas(); throw Error('Unexpected element: ' + tag); };
  window.innerHeight = 900;
  window.setTimeout = (fn, delay) => { const id = ++nextId; timers.set(id, { fn, at: clock + delay }); return id; };
  window.clearTimeout = id => timers.delete(id);
  window.requestAnimationFrame = fn => { const id = ++nextId; raf.set(id, fn); trace.maxRAF = Math.max(trace.maxRAF, raf.size); return id; };
  window.cancelAnimationFrame = id => raf.delete(id);
  if (!options.noIO) window.IntersectionObserver = class {
    constructor(callback, config) { this.callback = callback; this.config = config; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    emit(value) { this.callback([{ target: this.target, isIntersecting: value }]); }
  };
  const sandbox = { window, document, console };
  vm.runInContext(source, vm.createContext(sandbox), { filename: 'simulation-timeline.js' });
  const h = {
    trace, root, slider, output, status, document, window, raf, timers, observers,
    canvases, frames, cards, errors, fallbacks, model,
    near() { if (observers.length) observers[0].emit(true); else { root.rect = { top: 1000, bottom: 2300 }; window.fire('scroll'); } },
    async frame() {
      clock += 16;
      for (const [id, fn] of [...raf]) { raf.delete(id); fn(clock); }
      await flush();
    },
    async tick(milliseconds) {
      clock += milliseconds;
      for (const [id, timer] of [...timers]) if (timer.at <= clock && timers.has(id)) { timers.delete(id); timer.fn(); }
      await flush();
    },
    input(value) { slider.value = String(value); slider.fire('input'); },
    async seekDone(except = -1) { for (const video of trace.videos) if (video.index !== except && video.seeking) video.finishSeek(); await flush(); },
    async ready() {
      this.near();
      for (const video of trace.videos) video.loaded();
      await flush();
      await this.frame(); // Start the initial 0 -> 0 batch.
      await this.frame(); // Commit all eight initial frames in one callback.
      assert.equal(slider.disabled, false);
      return this;
    },
    async move(value) { this.input(value); await this.frame(); await this.seekDone(); await this.frame(); },
    pagehide() { window.fire('pagehide'); },
    visibleTimes() { return canvases.map(canvas => canvas.frame?.time ?? null); },
    assertFallbacksPresent() { for (let i = 0; i < canvases.length; i++) assert.ok(frames[i].children.includes(fallbacks[i])); }
  };
  return h;
}

function assertReady(h, progress, duration = 20) {
  const target = Math.min(duration * progress / 100, duration - Math.min(1 / 30, duration / 2));
  for (let i = 0; i < 8; i++) {
    assert.equal(h.canvases[i].frame.source, files[i]);
    close(h.canvases[i].frame.time, target);
    assert.equal(h.canvases[i].dataset.ready, 'true');
    assert.equal(h.frames[i].dataset.ready, 'true');
  }
  assert.equal(h.output.value, progress + '%');
  assert.equal(h.slider.style['--time-progress'], progress + '%');
  assert.equal(h.root.getAttribute('aria-busy'), 'false');
  h.assertFallbacksPresent();
}

function assertReleased(h) {
  assert.equal(h.raf.size, 0, 'All animation callbacks are cancelled');
  assert.equal(h.timers.size, 0, 'All deadline timers are cancelled');
  assert.equal(h.slider.listenerCount, 0);
  assert.equal(h.document.listenerCount, 0);
  assert.equal(h.window.listenerCount, 0);
  for (const video of h.trace.videos) {
    assert.equal(video.paused, true); assert.equal(video.listenerCount, 0);
    assert.equal(video.parentNode, null); assert.equal(video.getAttribute('src'), null);
  }
  for (const surface of h.trace.canvases.filter(canvas => canvas.index === null)) {
    assert.equal(surface.width, 0); assert.equal(surface.height, 0);
  }
}

test('loads lazily only near the section and initializes a public percentage range', async () => {
  const h = timeline();
  assert.equal(h.trace.videos.length, 0); assert.equal(h.trace.canvases.length, 8);
  assert.equal(h.slider.min, '0'); assert.equal(h.slider.max, '100'); assert.equal(h.slider.step, '0.1');
  assert.equal(h.slider.value, '0'); assert.equal(h.slider.disabled, true); assert.equal(h.output.value, '0%');
  assert.equal(h.root.getAttribute('aria-busy'), 'false');
  assert.match(h.observers[0].config.rootMargin, /480px/);
  h.observers[0].emit(false); await flush(); assert.equal(h.trace.videos.length, 0);
  h.near(); h.near(); assert.equal(h.trace.videos.length, 8); assert.equal(h.observers[0].disconnected, true);
  assert.equal(h.root.getAttribute('aria-busy'), 'true');
  for (const video of h.trace.videos) assert.equal(video.getAttribute('src'), files[video.index]);
  h.pagehide(); await flush(); assertReleased(h);
});

test('hidden background videos are paused, never play, have no controls and no layout footprint', async () => {
  const h = await timeline().ready();
  await h.move(25);
  for (const video of h.trace.videos) {
    assert.equal(video.hidden, true); assert.equal(video.style.display, 'none');
    assert.equal(video.controls, false); assert.equal(video.autoplay, false); assert.equal(video.loop, false);
    assert.equal(video.preload, 'auto'); assert.equal(video.muted, true); assert.equal(video.defaultMuted, true);
    assert.equal(video.playsInline, true); assert.equal(video.disableRemotePlayback, true);
    assert.equal(video.tabIndex, -1); assert.equal(video.getAttribute('aria-hidden'), 'true');
    assert.equal(video.paused, true);
    video.paused = false; video.fire('play'); assert.equal(video.paused, true);
    video.paused = false; video.fire('playing'); assert.equal(video.paused, true);
  }
  assert.equal(h.trace.playCalls, 0);
  assert.doesNotMatch(source, /\.play\s*\(/);
});

test('initial zero frame waits for every source and handles 0 -> 0 without a seeked event', async () => {
  const h = timeline(); h.near();
  for (const video of h.trace.videos.slice(0, 7)) video.loaded();
  await flush(); await h.frame(); assert.deepEqual(h.visibleTimes(), Array(8).fill(null));
  assert.ok(h.frames.every(frame => frame.dataset.ready === undefined));
  const last = h.trace.videos[7]; last.metadata(); await flush(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(null));
  last.loaded(); await flush(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(null), 'Initial seek must be prepared before commit');
  await h.frame(); assertReady(h, 0);
  assert.ok(h.trace.videos.every(video => video.seekTargets.length === 0));
  assert.equal(h.trace.canvases.length, 16, 'Only one staging buffer per source is needed initially');
  assert.equal(new Set(h.canvases.map(canvas => canvas.presentations[0].clock)).size, 1);
});

test('25%, 50%, 100%, reverse dragging and 0.1% keyboard inputs update the entire batch', async () => {
  const h = await timeline().ready();
  for (const progress of [25, 50, 100, 50, 25.1, 0]) {
    await h.move(progress); assertReady(h, progress);
    assert.equal(h.slider.disabled, false); assert.equal(h.slider.getAttribute('aria-valuetext'), progress + '%');
  }
  for (const video of h.trace.videos) assert.ok(video.seekTargets.every(time => time < video.duration));
  assert.equal(h.trace.canvases.length, 24, 'Eight front and eight reusable back buffers bound memory');
  assert.equal(h.trace.maxRAF, 1);
});

test('100% uses a decoder end guard even for very short videos', async () => {
  const h = await timeline({ duration: 0.02 }).ready();
  await h.move(100); assertReady(h, 100, 0.02);
  assert.ok(h.visibleTimes().every(time => time > 0 && time < 0.02));
});

test('rapid consecutive inputs coalesce before seeking and during an active batch: latest wins', async () => {
  const h = await timeline().ready();
  h.input(10); h.input(25); h.input(50); assert.equal(h.raf.size, 1);
  await h.frame();
  for (const video of h.trace.videos) assert.deepEqual(video.seekTargets, [10]);
  h.input(75); h.input(100); h.input(20);
  for (const video of h.trace.videos) assert.deepEqual(video.seekTargets, [10], 'No second batch starts while a source is seeking');
  await h.seekDone();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(0), 'Stale 50% batch must never be shown');
  for (const video of h.trace.videos) assert.deepEqual(video.seekTargets, [10, 4]);
  await h.seekDone(); await h.frame(); assertReady(h, 20);
  assert.ok(h.canvases.every(canvas => canvas.presentations.length === 2));
});

test('a newer input between decode completion and drawing invalidates the whole queued commit', async () => {
  const h = await timeline().ready();
  h.input(25); await h.frame(); await h.seekDone(); assert.equal(h.raf.size, 1);
  h.input(50); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(0));
  for (const video of h.trace.videos) assert.deepEqual(video.seekTargets, [5, 10]);
  await h.seekDone(); await h.frame(); assertReady(h, 50);
  assert.ok(h.canvases.every(canvas => canvas.presentations.length === 2));
});

test('one slow source keeps all eight charts on the previous complete batch', async () => {
  const h = await timeline().ready();
  h.input(25); await h.frame(); await h.seekDone(7); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(0)); assert.equal(h.output.value, '0%');
  assert.equal(h.slider.style['--time-progress'], '0%');
  assert.equal(h.root.getAttribute('aria-busy'), 'true'); assert.equal(h.slider.disabled, false);
  h.trace.videos[7].finishSeek(); await flush(); await h.frame(); assertReady(h, 25);
  assert.equal(new Set(h.canvases.map(canvas => canvas.presentations.at(-1).clock)).size, 1);
});

test('seeked alone cannot commit without decoded data; loadeddata can finish a paused seek', async () => {
  const h = await timeline().ready(); h.input(25); await h.frame();
  for (const video of h.trace.videos) video.finishSeek(1);
  await flush(); await h.frame(); assert.deepEqual(h.visibleTimes(), Array(8).fill(0));
  for (const video of h.trace.videos) video.finishSeek(2, 'loadeddata');
  await flush(); await h.frame(); assertReady(h, 25);
});

for (const stage of ['loading', 'seeking', 'idle']) {
  test(`a single source error during ${stage} freezes the whole timeline and cancels all resources`, async () => {
    const h = timeline();
    if (stage === 'loading') h.near();
    else { await h.ready(); await h.move(25); }
    if (stage === 'seeking') { h.input(50); await h.frame(); await h.seekDone(3); }
    const previous = h.visibleTimes();
    h.trace.videos[3].error = { code: 3 }; h.trace.videos[3].fire('error'); await flush();
    assert.equal(h.slider.disabled, true); assert.equal(h.root.getAttribute('aria-busy'), 'false');
    assert.deepEqual(h.visibleTimes(), previous); assert.equal(h.errors[3].hidden, false);
    assert.match(h.status.textContent, /unavailable.*stopped/i);
    assert.equal(h.output.value, stage === 'loading' ? '0%' : '25%');
    h.input(90); await h.frame(); assert.deepEqual(h.visibleTimes(), previous);
    h.assertFallbacksPresent(); assertReleased(h);
  });
}

for (const stage of ['loading', 'seeking']) {
  test(`a ${stage} timeout disables the whole timeline rather than hanging forever`, async () => {
    const h = timeline();
    if (stage === 'loading') {
      h.near(); for (const video of h.trace.videos.slice(0, 7)) video.loaded();
    } else { await h.ready(); h.input(50); await h.frame(); await h.seekDone(7); }
    const previous = h.visibleTimes(); await h.tick(stage === 'loading' ? 125000 : 35000);
    assert.deepEqual(h.visibleTimes(), previous); assert.equal(h.slider.disabled, true);
    assert.match(h.status.textContent, /unavailable/i); assert.equal(h.errors[7].hidden, false);
    assertReleased(h);
  });
}

test('a slow first download can finish after the old twenty-second limit', async () => {
  const h = timeline(); h.near(); await h.tick(35000);
  assert.doesNotMatch(h.status.textContent, /unavailable/i);
  for (const video of h.trace.videos) video.loaded();
  await flush(); await h.frame(); await h.frame(); assertReady(h, 0);
});

test('a slow seek can finish after the old ten-second limit', async () => {
  const h = await timeline().ready(); h.input(50); await h.frame(); await h.tick(15000);
  assert.doesNotMatch(h.status.textContent, /unavailable/i);
  await h.seekDone(); await h.frame(); assertReady(h, 50);
});

test('a staging draw failure cannot expose even one chart from the failed batch', async () => {
  const h = await timeline().ready(); await h.move(25);
  const presentations = h.canvases.map(canvas => canvas.presentations.length);
  h.trace.videos[6].failDraw = true; h.input(50); await h.frame(); await h.seekDone(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(5));
  assert.deepEqual(h.canvases.map(canvas => canvas.presentations.length), presentations);
  assert.equal(h.slider.disabled, true); assert.equal(h.output.value, '25%'); assert.equal(h.errors[6].hidden, false);
  assertReleased(h);
});

test('a visible-copy exception rolls every chart back to the last complete batch before paint', async () => {
  const h = await timeline().ready(); await h.move(25);
  h.canvases[4].failNextDraw = true; h.input(50); await h.frame(); await h.seekDone(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(5));
  assert.equal(h.slider.disabled, true); assert.equal(h.output.value, '25%');
  assert.ok(h.frames.every(frame => frame.dataset.ready === 'true')); assertReleased(h);
});

test('failure before the first full draw retains all original start-frame fallbacks', async () => {
  const h = timeline(); h.near(); for (const video of h.trace.videos) video.loaded();
  h.trace.videos[4].failDraw = true; await flush(); await h.frame(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(null));
  assert.ok(h.frames.every(frame => frame.dataset.ready === undefined));
  h.assertFallbacksPresent(); assert.equal(h.slider.disabled, true); assertReleased(h);
});

for (const stage of ['before DOM ready', 'before loading', 'loading', 'queued work', 'seeking', 'queued draw', 'idle']) {
  test(`pagehide during ${stage} cancels initialization, promises, timers, observers and media`, async () => {
    const h = timeline({ domLoading: stage === 'before DOM ready' });
    if (stage === 'loading') h.near();
    if (['queued work', 'seeking', 'queued draw', 'idle'].includes(stage)) await h.ready();
    if (['queued work', 'seeking', 'queued draw'].includes(stage)) h.input(50);
    if (['seeking', 'queued draw'].includes(stage)) await h.frame();
    if (stage === 'queued draw') await h.seekDone();
    const previous = h.visibleTimes(); h.pagehide(); await flush();
    h.document.fire('DOMContentLoaded'); h.near(); h.input(90); await h.tick(50000); await h.frame();
    assert.deepEqual(h.visibleTimes(), previous); assertReleased(h);
    if (stage !== 'before DOM ready') {
      assert.equal(h.slider.disabled, true); assert.equal(h.root.getAttribute('aria-busy'), 'false');
      assert.ok(h.observers.every(observer => observer.disconnected));
    }
  });
}

test('without IntersectionObserver the same near-section gate uses removable scroll/resize listeners', async () => {
  const h = timeline({ noIO: true });
  assert.equal(h.trace.videos.length, 0); h.window.fire('resize'); assert.equal(h.trace.videos.length, 0);
  await h.ready(); assertReady(h, 0); h.pagehide(); await flush(); assertReleased(h);
});

test('DOM readiness does not force media loading, and absent sections leave no listeners', async () => {
  const h = timeline({ domLoading: true });
  assert.equal(h.trace.lookups.length, 0); h.document.fire('DOMContentLoaded'); h.document.fire('DOMContentLoaded');
  assert.equal(h.observers.length, 1); assert.equal(h.trace.videos.length, 0);
  await h.ready(); assertReady(h, 0);
  const absent = timeline({ noRoot: true }); assertReleased(absent);
});

for (const options of [{ count: 7 }, { duplicate: true }, { invalidSource: true }]) {
  test('missing, duplicate or nonlocal sources fail as one group: ' + JSON.stringify(options), () => {
    const h = timeline(options);
    assert.equal(h.slider.disabled, true); assert.equal(h.trace.videos.length, 0);
    assert.match(h.status.textContent, /unavailable/i); assertReleased(h);
  });
}

test('invalid duration and missing canvas support do not leave a permanently busy timeline', async () => {
  const duration = timeline(); duration.near(); duration.trace.videos[0].metadata(Infinity); await flush();
  assert.equal(duration.slider.disabled, true); assert.equal(duration.root.getAttribute('aria-busy'), 'false'); assertReleased(duration);
  const canvas = timeline({ noCanvas: true }); canvas.near(); await flush();
  assert.equal(canvas.slider.disabled, true); assert.equal(canvas.trace.videos.length, 0); assertReleased(canvas);
});

test('960 x 540 display and staging canvases resample real 1920 x 1080 frames without resizing media', async () => {
  const h = await timeline({ width: 960, height: 540 }).ready();
  await h.move(25); await h.move(50); assertReady(h, 50);
  assert.ok(h.trace.canvases.every(canvas => canvas.width === 960 && canvas.height === 540));
  assert.ok(h.trace.videos.every(video => video.videoWidth === 1920 && video.videoHeight === 1080));
  for (const draw of h.trace.draws.filter(draw => draw.index === null)) assert.deepEqual(draw.dimensions, [0, 0, 960, 540]);
  assert.equal(h.trace.canvases.length, 24);
});

test('dragging back to the last committed percentage cancels a stale batch without redrawing it', async () => {
  const h = await timeline().ready(); await h.move(25);
  h.input(50); await h.frame(); h.input(25); await h.seekDone(); await h.frame();
  assertReady(h, 25); assert.ok(h.canvases.every(canvas => canvas.presentations.length === 2));
  await h.move(50); assertReady(h, 50);
});

test('an interrupted load fails once and retains every fallback instead of removing one chart', async () => {
  const h = timeline(); h.near(); h.trace.videos[2].fire('abort'); await flush();
  assert.equal(h.slider.disabled, true); assert.equal(h.errors[2].hidden, false);
  assert.deepEqual(h.visibleTimes(), Array(8).fill(null)); h.assertFallbacksPresent(); assertReleased(h);
});

test('a lost display context stops all charts before staging or partially copying a new batch', async () => {
  const h = await timeline().ready(); await h.move(25);
  const presentations = h.canvases.map(canvas => canvas.presentations.length);
  h.canvases[4].contextLost = true; h.input(50); await h.frame(); await h.seekDone(); await h.frame();
  assert.deepEqual(h.visibleTimes(), Array(8).fill(5));
  assert.deepEqual(h.canvases.map(canvas => canvas.presentations.length), presentations);
  assert.equal(h.slider.disabled, true); assert.equal(h.output.value, '25%'); assertReleased(h);
});

test('visibility changes only reinforce pause, and the simulation range never accesses 3D state', async () => {
  const h = await timeline().ready();
  const before = JSON.stringify(h.model), pauses = h.trace.videos.map(video => video.pauseCalls);
  h.document.hidden = true; h.document.fire('visibilitychange');
  assert.ok(h.trace.videos.every((video, index) => video.pauseCalls > pauses[index]));
  h.document.hidden = false; h.document.fire('visibilitychange'); await h.move(50); await h.move(0);
  assert.equal(JSON.stringify(h.model), before); assert.deepEqual(h.trace.lookups, ['simulations']);
  assert.ok(h.trace.rootLookups.every(selector => ['#simulation-time', '#simulation-time-output', '#simulation-time-status'].includes(selector)));
  assert.equal(h.trace.playCalls, 0);
  assert.doesNotMatch(source, /fetch\s*\(|requestVideoFrameCallback|MagSpinDynamics|MagnusThree|wind-speed|time-series|\.play\s*\(/);
});
