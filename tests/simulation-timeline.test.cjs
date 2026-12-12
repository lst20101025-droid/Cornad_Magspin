'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../docs/assets/js/simulation-timeline.js'), 'utf8');
const html = fs.readFileSync(path.resolve(__dirname, '../docs/index.html'), 'utf8');
const dataTag = html.match(/<script\b[^>]*\bid="simulation-data"[^>]*>([\s\S]*?)<\/script>/);
assert.ok(dataTag, 'The production HTML must embed the real simulation data.');
const rawData = dataTag[1], production = JSON.parse(rawData);
const canvasTags = [...html.matchAll(/<canvas\b[^>]*\bclass="simulation-chart"[^>]*>/g)].map(match => match[0]);
const attribute = (tag, name) => tag.match(new RegExp('\\b' + name + '="([^"]*)"'))?.[1];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);

class Events {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  fire(type, values = {}) {
    for (const fn of [...(this.listeners.get(type) || [])]) fn({ type, target: this, ...values });
  }
  get listenerCount() { return [...this.listeners.values()].reduce((sum, list) => sum + list.size, 0); }
}

class Element extends Events {
  constructor(tag, id = '') {
    super();
    this.tagName = tag.toUpperCase(); this.id = id;
    this.dataset = {}; this.attributes = new Map(); this.children = [];
    this.parentElement = null; this.hidden = false;
    this.value = ''; this.disabled = false; this.textContent = '';
    this.style = { setProperty(key, value) { this[key] = value; } };
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
  querySelector() { return null; }
  closest(selector) { return this.parentElement?.selector === selector ? this.parentElement : this.parentElement?.closest(selector) || null; }
}

function timeline(options = {}) {
  const trace = { lookups: [], rootLookups: [], parses: 0, serial: 0, painted: [] };
  const document = new Events(), window = new Events();
  const root = new Element('section', 'simulations');
  const slider = new Element('input', 'simulation-time');
  const output = new Element('output', 'simulation-time-output');
  const status = new Element('p', 'simulation-time-status');
  const script = new Element('script', 'simulation-data');
  const data = options.mutate ? structuredClone(production) : null;
  if (options.mutate) options.mutate(data);
  script.type = 'application/json';
  script.textContent = options.raw ?? (data ? JSON.stringify(data) : rawData);
  slider.value = String(options.value ?? 0);
  const ids = { 'simulation-time': slider, 'simulation-time-output': output, 'simulation-time-status': status, 'simulation-data': script };
  root.querySelector = selector => { trace.rootLookups.push(selector); return options.missing === selector ? null : ids[selector.slice(1)] || null; };
  const canvases = [], frames = [], errors = [], fallbacks = [];

  for (const tag of canvasTags.slice(0, options.count ?? 8)) {
    const card = new Element('figure'); card.selector = '.simulation-card';
    const frame = new Element('div'); frame.selector = '.simulation-frame';
    const canvas = new Element('canvas');
    canvas.width = Number(attribute(tag, 'width')); canvas.height = Number(attribute(tag, 'height'));
    canvas.dataset.scenario = attribute(tag, 'data-scenario'); canvas.dataset.series = attribute(tag, 'data-series');
    canvas.setAttribute('aria-label', attribute(tag, 'aria-label'));
    const fallback = new Element('img'), error = new Element('p'); error.hidden = true;
    card.querySelector = selector => selector === '.simulation-chart-error' ? error : null;
    root.appendChild(card); card.appendChild(frame); frame.appendChild(fallback); frame.appendChild(canvas); card.appendChild(error);
    const context = {
      paths: [], labels: [], dots: [], boxes: [], stack: [], currentPath: [], frames: 0,
      isContextLost: () => Boolean(canvas.contextLost),
      fillRect(x, y, width, height) {
        if (canvas.failDraw) throw new Error('Canvas failed.');
        if (x === 0 && y === 0 && width === canvas.width && height === canvas.height) {
          this.paths = []; this.labels = []; this.dots = []; this.boxes = []; this.frames++;
          trace.painted.push({ canvas: canvases.indexOf(canvas), serial: trace.serial });
        }
      },
      strokeRect(...box) { this.boxes.push(box); },
      beginPath() { this.currentPath = []; },
      moveTo(x, y) { this.currentPath.push([x, y]); },
      lineTo(x, y) { this.currentPath.push([x, y]); },
      stroke() { this.paths.push({ color: this.strokeStyle, width: this.lineWidth, points: this.currentPath.slice() }); },
      arc(x, y, radius) { this.dots.push({ x, y, radius, color: this.fillStyle }); },
      fill() {},
      fillText(text, x, y) { this.labels.push({ text, x, y, font: this.font, align: this.textAlign }); },
      save() { this.stack.push({ font: this.font, textAlign: this.textAlign, fillStyle: this.fillStyle }); },
      restore() { Object.assign(this, this.stack.pop()); },
      translate() {}, rotate() {}
    };
    canvas.context = context;
    canvas.getContext = (type, settings) => {
      assert.equal(type, '2d'); assert.equal(settings.alpha, false);
      return options.noCanvas && canvases[0] === canvas ? null : context;
    };
    canvases.push(canvas); frames.push(frame); errors.push(error); fallbacks.push(fallback);
  }
  if (options.duplicate) canvases[7].dataset = { ...canvases[0].dataset };
  if (options.invalidSeries) canvases[0].dataset.series = 'invented';
  root.querySelectorAll = selector => { assert.equal(selector, 'canvas.simulation-chart'); return canvases; };
  document.readyState = options.domLoading ? 'loading' : 'complete';
  document.getElementById = id => {
    trace.lookups.push(id); assert.equal(id, 'simulations', 'Do not access any 3D viewer DOM.');
    return options.noRoot ? null : root;
  };
  const forbidden = () => { throw new Error('No media, network, observers, timers, or animation waits are permitted.'); };
  document.createElement = forbidden;
  window.fetch = forbidden; window.IntersectionObserver = forbidden;
  window.setTimeout = forbidden; window.requestAnimationFrame = forbidden;
  const sandbox = { window, document, fetch: forbidden, IntersectionObserver: forbidden, console,
    JSON: { parse(text) { trace.parses++; return JSON.parse(text); } } };
  vm.runInContext(source, vm.createContext(sandbox), { filename: 'simulation-timeline.js' });
  return {
    trace, root, slider, output, status, document, window, canvases, frames, errors, fallbacks,
    input(value) { trace.serial++; slider.value = String(value); slider.fire('input'); },
    assertFallbacks() { frames.forEach((frame, index) => assert.ok(frame.children.includes(fallbacks[index]))); }
  };
}

function assertReady(h, time) {
  assert.equal(h.slider.disabled, false);
  assert.equal(h.slider.value, String(time)); assert.equal(h.output.value, time + ' s');
  assert.equal(h.output.textContent, time + ' s');
  assert.equal(h.slider.getAttribute('aria-valuetext'), time + ' seconds');
  assert.equal(h.slider.style['--time-progress'], time + '%');
  assert.equal(h.root.getAttribute('aria-busy'), 'false');
  h.canvases.forEach((canvas, index) => {
    assert.equal(canvas.dataset.time, String(time)); assert.equal(canvas.dataset.ready, 'true');
    assert.equal(h.frames[index].dataset.ready, 'true');
    assert.match(canvas.getAttribute('aria-label'), new RegExp(' at ' + time + ' seconds$'));
    assert.equal((canvas.getAttribute('aria-label').match(/ at /g) || []).length, 1);
    assert.equal(h.errors[index].hidden, true);
  });
  h.assertFallbacks();
}

const curves = canvas => canvas.context.paths.filter(line => line.width === 2.4 && line.points.length !== 2 ||
  line.width === 2.4 && line.points.length === 2 && line.points[0][0] === 115);

function verifyCoordinates(canvas, index) {
  const context = canvas.context;
  const ticks = context.labels.filter(label => label.align === 'right').map(label => ({ value: Number(label.text), y: label.y }));
  const low = ticks.find(tick => tick.y === 470), high = ticks.find(tick => tick.y === 27);
  assert.ok(low && high, 'Real data must have a bounded, labelled y axis.');
  const values = production.scenarios[canvas.dataset.scenario];
  const lines = canvas.dataset.series === 'energy' ? [values.energy.baseline, values.energy.magnus] : [values.torques[Number(canvas.dataset.series.slice(-1)) - 1]];
  const paths = curves(canvas);
  assert.equal(paths.length, lines.length);
  lines.forEach((series, line) => {
    assert.equal(paths[line].points.length, index + 1);
    for (let sample = 0; sample <= index; sample++) {
      const [x, y] = paths[line].points[sample];
      close(x, 115 + production.time[sample] / 100 * 806);
      close(y, 470 - (series[sample] - low.value) / (high.value - low.value) * 443);
    }
    close(context.dots[line].x, paths[line].points[index][0]);
    close(context.dots[line].y, paths[line].points[index][1]);
  });
}

function assertFailed(h) {
  assert.equal(h.slider.disabled, true); assert.equal(h.root.getAttribute('aria-busy'), 'false');
  assert.match(h.status.textContent, /unavailable.*original starting charts/i);
  assert.ok(h.errors.every(error => !error.hidden && /simulation data/i.test(error.textContent)));
  assert.ok(h.frames.every(frame => frame.dataset.ready === undefined));
  assert.ok(h.canvases.every(canvas => canvas.dataset.ready === undefined && canvas.dataset.time === undefined));
  h.assertFallbacks();
}

test('production HTML has one enabled seconds range, eight real chart mappings and inline original samples', () => {
  const ranges = [...html.matchAll(/<input\b[^>]*\btype="range"[^>]*>/g)].filter(match => /id="simulation-time"/.test(match[0]));
  assert.equal(ranges.length, 1);
  for (const [name, value] of Object.entries({ min: '0', max: '100', step: '0.05', value: '0' })) assert.equal(attribute(ranges[0][0], name), value);
  assert.doesNotMatch(ranges[0][0], /\bdisabled\b/);
  assert.equal(canvasTags.length, 8); assert.equal(production.version, 1); assert.equal(production.timeUnit, 's');
  assert.equal(production.time.length, 2001); assert.equal(production.time[0], 0); assert.equal(production.time.at(-1), 100);
  production.time.forEach((time, index) => close(time, index * 0.05));
  for (const scenario of Object.values(production.scenarios)) {
    assert.equal(scenario.energy.baseline[0], 0); assert.equal(scenario.energy.magnus[0], 0);
    scenario.torques.forEach((values, index) => close(values[0], [-0.28030670346321374, 0.17008576379042445, 0.09027239766539312][index]));
  }
});

test('initialization draws all eight original t=0 charts synchronously without any gated loading', () => {
  const h = timeline(); assertReady(h, 0);
  assert.equal(h.trace.parses, 1); assert.equal(h.slider.min, '0'); assert.equal(h.slider.max, '100'); assert.equal(h.slider.step, '0.05');
  assert.equal(h.trace.painted.length, 8); assert.equal(new Set(h.trace.painted.map(record => record.serial)).size, 1);
  h.canvases.forEach(canvas => { assert.equal(canvas.width, 960); assert.equal(canvas.height, 540); verifyCoordinates(canvas, 0); });
  assert.doesNotMatch(source, /fetch\s*\(|createElement|IntersectionObserver|requestAnimationFrame|setTimeout|seek|\.play\s*\(/);
});

for (const time of [25, 50, 70, 100]) {
  test(`input immediately displays all original samples up to ${time} s in a single synchronous batch`, () => {
    const h = timeline(); h.input(time); assertReady(h, time);
    h.canvases.forEach(canvas => verifyCoordinates(canvas, time * 20));
    assert.deepEqual(h.trace.painted.slice(-8).map(record => record.canvas), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.ok(h.trace.painted.slice(-8).every(record => record.serial === 1));
    assert.equal(h.trace.parses, 1, 'The inline dataset is parsed and validated only on initialization.');
  });
}

test('reverse drag removes all future samples, including returning to the real nonzero initial torques', () => {
  const h = timeline();
  for (const time of [100, 70, 50, 25, 0]) {
    h.input(time); assertReady(h, time); h.canvases.forEach(canvas => verifyCoordinates(canvas, time * 20));
  }
});

test('rapid inputs are latest-wins immediately even if no animation callbacks can run', () => {
  const h = timeline();
  for (const time of [10, 90, 20, 100, 70, 0, 50]) { h.input(time); assertReady(h, time); }
  h.canvases.forEach(canvas => verifyCoordinates(canvas, 1000));
  assert.equal(h.trace.parses, 1); assert.equal(h.slider.listenerCount, 1);
});

test('0.05-second sample snapping and bounds keep labels and every plotted series synchronized', () => {
  const h = timeline();
  for (const [input, expected] of [[25.026, 25.05], [70.011, 70], [99.999, 100], [-1, 0], [101, 100]]) {
    h.input(input); assertReady(h, expected); h.canvases.forEach(canvas => verifyCoordinates(canvas, Math.round(expected * 20)));
  }
});

test('a slider moved before initialization is respected rather than forcibly reset', () => {
  const h = timeline({ value: 70 }); assertReady(h, 70);
  h.canvases.forEach(canvas => verifyCoordinates(canvas, 1400));
  const loading = timeline({ domLoading: true });
  loading.slider.value = '50'; assert.equal(loading.trace.parses, 0);
  loading.document.fire('DOMContentLoaded'); assertReady(loading, 50);
  loading.document.fire('DOMContentLoaded'); assert.equal(loading.trace.parses, 1); assert.equal(loading.slider.listenerCount, 1);
});

test('all energy and all torque plots retain their respective shared scales, labels and original colors', () => {
  const h = timeline(); h.input(100);
  const yLabels = canvas => canvas.context.labels.filter(label => label.align === 'right').map(label => label.text);
  for (const kind of ['energy', 'torque']) {
    const group = h.canvases.filter(canvas => (canvas.dataset.series === 'energy') === (kind === 'energy'));
    for (const canvas of group) assert.deepEqual(yLabels(canvas), yLabels(group[0]));
  }
  h.canvases.forEach(canvas => {
    const labels = canvas.context.labels.map(label => label.text);
    assert.ok(labels.includes('Time (s)'));
    if (canvas.dataset.series === 'energy') {
      assert.ok(labels.includes('Without Magnus effect')); assert.ok(labels.includes('With Magnus effect (RL)'));
      assert.ok(labels.includes('Cumulative net electrical energy (J)'));
      assert.deepEqual(curves(canvas).map(line => line.color), ['#0072bd', '#d95319']);
    } else {
      assert.ok(labels.includes('Motor torque (N·m)')); assert.ok(labels.includes('Cylinder ' + canvas.dataset.series.slice(-1) + ' (RL)'));
      assert.equal(curves(canvas)[0].color, ['#0072bd', '#d95319', '#77ac30'][Number(canvas.dataset.series.slice(-1)) - 1]);
    }
  });
});

test('pagehide and BFCache pageshow preserve interactive charts and restore the current range value', () => {
  const h = timeline(); h.input(70); h.window.fire('pagehide', { persisted: true });
  h.window.fire('pageshow', { persisted: true }); assertReady(h, 70);
  h.slider.value = '25'; h.window.fire('pageshow', { persisted: true }); assertReady(h, 25);
  h.input(100); assertReady(h, 100); h.input(0); assertReady(h, 0);
  assert.equal(h.trace.parses, 1); assert.equal(h.slider.listenerCount, 1);
});

for (const [name, options] of [
  ['invalid JSON', { raw: '{broken' }],
  ['nonfinite number', { raw: rawData.replace('-0.28030670346321374', '1e999') }],
  ['wrong version', { mutate: data => { data.version = 2; } }],
  ['wrong time unit', { mutate: data => { data.timeUnit = '%'; } }],
  ['nonmonotonic time', { mutate: data => { data.time[300] = data.time[299]; } }],
  ['shifted start', { mutate: data => { data.time[0] = 0.05; } }],
  ['missing endpoint', { mutate: data => { data.time[2000] = 99.95; } }],
  ['wrong sample spacing', { mutate: data => { data.time[300] += 0.01; } }],
  ['short timeline', { mutate: data => { data.time.pop(); } }],
  ['missing scenario', { mutate: data => { delete data.scenarios.random; } }],
  ['missing energy series', { mutate: data => { delete data.scenarios.fixed.energy.magnus; } }],
  ['short torque series', { mutate: data => { data.scenarios.random.torques[2].pop(); } }],
  ['null value', { mutate: data => { data.scenarios.fixed.torques[0][100] = null; } }],
  ['numeric string', { mutate: data => { data.scenarios.random.energy.baseline[50] = '0'; } }],
  ['missing JSON element', { missing: '#simulation-data' }],
  ['missing chart', { count: 7 }],
  ['duplicate chart', { duplicate: true }],
  ['invalid series', { invalidSeries: true }],
  ['unavailable canvas', { noCanvas: true }]
]) {
  test(`${name} gives one clear English fallback error instead of leaving pending work`, () => {
    const h = timeline(options); assertFailed(h);
    assert.equal(h.trace.painted.length, 0);
    h.input(50); assertFailed(h);
  });
}

test('canvas failure returns all eight frames to original real-image fallbacks and does not throw', () => {
  for (const mode of ['contextLost', 'failDraw']) {
    const h = timeline(); h.input(25); h.canvases[4][mode] = true;
    assert.doesNotThrow(() => h.input(70)); assertFailed(h);
    h.window.fire('pageshow'); assertFailed(h);
  }
});

test('absent section is a quiet no-op and missing timeline controls report failure safely', () => {
  const absent = timeline({ noRoot: true });
  assert.equal(absent.trace.parses, 0); assert.equal(absent.trace.painted.length, 0);
  assert.equal(absent.document.listenerCount, 0); assert.equal(absent.window.listenerCount, 0);
  for (const missing of ['#simulation-time', '#simulation-time-output', '#simulation-time-status']) {
    assert.doesNotThrow(() => timeline({ missing }));
  }
});

test('the shared slider never accesses the separate 3D controller or creates controls and media', () => {
  const h = timeline(); h.input(70); h.input(0);
  assert.deepEqual(h.trace.lookups, ['simulations']);
  assert.ok(h.trace.rootLookups.every(selector => ['#simulation-time', '#simulation-time-output', '#simulation-time-status', '#simulation-data'].includes(selector)));
  assert.doesNotMatch(source, /MagSpinDynamics|MagnusThree|wind-speed|time-series|model-viewer|<video/);
  assert.equal(h.root.children.length, 8); assert.equal(h.slider.listenerCount, 1);
});
