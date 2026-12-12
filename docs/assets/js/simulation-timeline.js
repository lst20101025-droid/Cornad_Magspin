(function () {
  'use strict';

  let initialized = false;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize);
  else initialize();

  function initialize() {
    document.removeEventListener('DOMContentLoaded', initialize);
    if (initialized) return;
    initialized = true;
    const root = document.getElementById('simulations');
    if (!root) return;
    const slider = root.querySelector('#simulation-time');
    const output = root.querySelector('#simulation-time-output');
    const status = root.querySelector('#simulation-time-status');
    const entries = Array.from(root.querySelectorAll('canvas.simulation-chart')).map(canvas => {
      const frame = canvas.closest('.simulation-frame');
      const card = canvas.closest('.simulation-card') || (frame && frame.parentElement);
      return { canvas, frame, error: card && card.querySelector('.simulation-chart-error'), baseName: canvas.getAttribute('aria-label') };
    });
    const colors = ['#0072bd', '#d95319', '#77ac30'];
    const plot = { left: 115, right: 921, top: 27, bottom: 470 };
    let data, ranges, desired = 0, failed = false;
    root.setAttribute('aria-busy', 'false');

    function fail() {
      failed = true;
      if (slider) slider.disabled = true;
      if (status) status.textContent = 'The simulation timeline is unavailable. Showing the original starting charts.';
      root.setAttribute('aria-busy', 'false');
      for (const entry of entries) {
        delete entry.canvas.dataset.ready;
        delete entry.canvas.dataset.time;
        if (entry.frame) delete entry.frame.dataset.ready;
        if (entry.error) {
          entry.error.textContent = 'This chart could not be drawn from the simulation data. The original starting chart is shown instead.';
          entry.error.hidden = false;
        }
      }
    }

    function niceRange(bounds) {
      const low = Math.min(0, bounds.min), high = Math.max(0, bounds.max);
      const span = high - low || 1;
      const power = Math.pow(10, Math.floor(Math.log10(span / 6)));
      const step = [1, 2, 2.5, 5, 10].find(value => value * power >= span / 6) * power;
      const min = Math.floor((low - span * 0.02) / step) * step;
      const max = Math.ceil((high + span * 0.02) / step) * step;
      return { min, max, step, count: Math.round((max - min) / step) };
    }

    function validate() {
      if (!data || data.version !== 1 || data.timeUnit !== 's' || !Array.isArray(data.time) || data.time.length !== 2001) throw new Error('Invalid simulation time.');
      data.time.forEach((value, index) => {
        if (!Number.isFinite(value) || Math.abs(value - index * 0.05) > 1e-8 || (index > 0 && value <= data.time[index - 1])) throw new Error('Invalid simulation time.');
      });
      const bounds = { energy: { min: Infinity, max: -Infinity }, torque: { min: Infinity, max: -Infinity } };
      for (const name of ['fixed', 'random']) {
        const scenario = data.scenarios && data.scenarios[name];
        if (!scenario || !scenario.energy || !Array.isArray(scenario.torques) || scenario.torques.length !== 3) throw new Error('Missing simulation series.');
        for (const [kind, series] of [['energy', [scenario.energy.baseline, scenario.energy.magnus]], ['torque', scenario.torques]]) {
          for (const values of series) {
            if (!Array.isArray(values) || values.length !== data.time.length) throw new Error('Invalid simulation series length.');
            for (const value of values) {
              if (!Number.isFinite(value)) throw new Error('Invalid simulation value.');
              bounds[kind].min = Math.min(bounds[kind].min, value);
              bounds[kind].max = Math.max(bounds[kind].max, value);
            }
          }
        }
      }
      ranges = { energy: niceRange(bounds.energy), torque: niceRange(bounds.torque) };
    }

    function draw(entry, index) {
      const context = entry.context, range = entry.range;
      const x = time => plot.left + time / 100 * (plot.right - plot.left);
      const y = value => plot.bottom - (value - range.min) / (range.max - range.min) * (plot.bottom - plot.top);
      context.fillStyle = '#fff';
      context.fillRect(0, 0, entry.canvas.width, entry.canvas.height);
      context.font = '18px Arial, sans-serif';
      context.lineWidth = 1;
      context.strokeStyle = '#e5e7eb';
      context.fillStyle = '#303030';
      context.textAlign = 'center';
      context.textBaseline = 'top';
      for (let time = 0; time <= 100; time += 10) {
        context.beginPath(); context.moveTo(x(time), plot.top); context.lineTo(x(time), plot.bottom); context.stroke();
        context.fillText(String(time), x(time), plot.bottom + 10);
      }
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      for (let tick = 0; tick <= range.count; tick++) {
        const value = range.min + tick * range.step;
        context.beginPath(); context.moveTo(plot.left, y(value)); context.lineTo(plot.right, y(value)); context.stroke();
        const label = Math.abs(value) < range.step * 1e-8 ? '0' : String(Number(value.toPrecision(10)));
        context.fillText(label, plot.left - 9, y(value));
      }
      context.strokeStyle = '#808080';
      context.strokeRect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
      context.font = '20px Arial, sans-serif';
      context.textAlign = 'center';
      context.fillText('Time (s)', (plot.left + plot.right) / 2, 514);
      context.save();
      context.translate(64, (plot.top + plot.bottom) / 2);
      context.rotate(-Math.PI / 2);
      context.fillText(entry.energy ? 'Cumulative net electrical energy (J)' : 'Motor torque (N·m)', 0, 0);
      context.restore();

      for (const line of entry.lines) {
        context.strokeStyle = line.color;
        context.fillStyle = line.color;
        context.lineWidth = 2.4;
        context.beginPath();
        context.moveTo(x(data.time[0]), y(line.values[0]));
        for (let sample = 1; sample <= index; sample++) context.lineTo(x(data.time[sample]), y(line.values[sample]));
        context.stroke();
        // The real initial torque is nonzero; a point also makes t = 0 visible.
        context.beginPath(); context.arc(x(data.time[index]), y(line.values[index]), 3, 0, Math.PI * 2); context.fill();
      }
      context.fillStyle = 'rgba(255,255,255,0.95)';
      context.fillRect(123, 32, entry.energy ? 320 : 215, entry.lines.length * 24 + 6);
      context.font = '18px Arial, sans-serif';
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      entry.lines.forEach((line, position) => {
        const top = 47 + position * 24;
        context.strokeStyle = line.color;
        context.beginPath(); context.moveTo(127, top); context.lineTo(154, top); context.stroke();
        context.fillStyle = '#161616'; context.fillText(line.label, 158, top);
      });
    }

    function drawBatch() {
      if (failed) return;
      try {
        for (const entry of entries) {
          if (entry.context.isContextLost && entry.context.isContextLost()) throw new Error('Canvas unavailable.');
        }
        // All displayed surfaces are painted in one synchronous batch, with no media or network waits.
        for (const entry of entries) draw(entry, desired);
        const time = Number(data.time[desired].toFixed(2));
        for (const entry of entries) {
          entry.canvas.dataset.ready = 'true';
          entry.canvas.dataset.time = String(time);
          entry.canvas.setAttribute('aria-label', entry.baseName + ' at ' + time + ' seconds');
          if (entry.frame) entry.frame.dataset.ready = 'true';
        }
      } catch (_) { fail(); }
    }

    function displayTime() {
      const value = Number(slider.value);
      desired = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value)) * 20) : desired;
      const label = String(Number(data.time[desired].toFixed(2)));
      slider.value = label;
      output.value = label + ' s';
      output.textContent = label + ' s';
      slider.setAttribute('aria-valuetext', label + ' seconds');
      slider.style.setProperty('--time-progress', label + '%');
    }

    try {
      if (!slider || !output || !status) throw new Error('Missing timeline controls.');
      const script = root.querySelector('#simulation-data');
      if (!script || script.type !== 'application/json') throw new Error('Missing simulation data.');
      data = JSON.parse(script.textContent);
      validate();
      const seen = new Set();
      if (entries.length !== 8) throw new Error('Eight charts are required.');
      for (const entry of entries) {
        const name = entry.canvas.dataset.scenario, series = entry.canvas.dataset.series;
        const key = name + '/' + series;
        if (!['fixed', 'random'].includes(name) || !/^(energy|motor-[123])$/.test(series) || seen.has(key)) throw new Error('Invalid chart selection.');
        seen.add(key);
        const scenario = data.scenarios[name];
        entry.energy = series === 'energy';
        const motor = entry.energy ? 0 : Number(series.slice(-1)) - 1;
        entry.lines = entry.energy ? [
          { values: scenario.energy.baseline, color: colors[0], label: 'Without Magnus effect' },
          { values: scenario.energy.magnus, color: colors[1], label: 'With Magnus effect (RL)' }
        ] : [{ values: scenario.torques[motor], color: colors[motor], label: 'Cylinder ' + (motor + 1) + ' (RL)' }];
        entry.range = ranges[entry.energy ? 'energy' : 'torque'];
        entry.baseName = entry.baseName || name + ' wind direction: ' + (entry.energy ? 'net energy comparison' : 'motor ' + (motor + 1) + ' torque');
        entry.context = entry.canvas.getContext('2d', { alpha: false });
        if (!entry.context) throw new Error('Canvas unavailable.');
        if (entry.error) { entry.error.hidden = true; entry.error.textContent = ''; }
      }
      slider.min = '0'; slider.max = '100'; slider.step = '0.05';
      slider.disabled = false;
      displayTime();
      drawBatch();
      if (failed) return;
      status.textContent = 'All eight charts are synchronized. Time is shown in seconds.';
      slider.addEventListener('input', function () {
        if (failed) return;
        displayTime();
        drawBatch();
      });
      // BFCache restores the same listeners; repaint any restored range value without destroying them.
      window.addEventListener('pageshow', function () {
        if (failed) return;
        displayTime();
        drawBatch();
      });
    } catch (_) { fail(); }
  }
})();
