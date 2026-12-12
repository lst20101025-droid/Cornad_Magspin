(function () {
  'use strict';

  const LOAD_TIMEOUT_MS = 120000;
  const SEEK_TIMEOUT_MS = 30000;
  // A media-decoder end guard, not a conversion to simulation time.
  const END_FRAME_SECONDS = 1 / 30;
  const PRELOAD_MARGIN = 480;
  const CANCELLED = new Error('Simulation timeline stopped.');
  let cancelled = false;
  let dispose = null;

  function onPageHide() {
    cancelled = true;
    document.removeEventListener('DOMContentLoaded', initialize);
    window.removeEventListener('pagehide', onPageHide);
    if (dispose) dispose();
  }

  window.addEventListener('pagehide', onPageHide);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize);
  } else {
    initialize();
  }

  function initialize() {
    document.removeEventListener('DOMContentLoaded', initialize);
    if (cancelled) return;
    const root = document.getElementById('simulations');
    if (!root) {
      window.removeEventListener('pagehide', onPageHide);
      return;
    }
    const slider = root.querySelector('#simulation-time');
    const output = root.querySelector('#simulation-time-output');
    const status = root.querySelector('#simulation-time-status');
    if (!slider || !output || !status) {
      root.setAttribute('aria-busy', 'false');
      window.removeEventListener('pagehide', onPageHide);
      return;
    }

    let entries = [];
    let started = false;
    let loaded = false;
    let stopped = false;
    let failed = false;
    let working = false;
    let desired = 0;
    let committed = null;
    let frameId = null;
    let stopObserving = function () {};
    const listeners = new Set();
    const pending = new Set();
    const percent = value => String(Math.round(value * 10) / 10) + '%';
    const inactive = () => stopped || failed;

    function listen(target, type, callback, options) {
      target.addEventListener(type, callback, options);
      const remove = function () {
        target.removeEventListener(type, callback, options);
        listeners.delete(remove);
      };
      listeners.add(remove);
      return remove;
    }

    function pause(video) {
      if (!video) return;
      try { video.pause(); } catch (_) { /* A failed decoder must not block cleanup. */ }
    }

    function sourceError(entry, message) {
      const error = new Error(message);
      error.entry = entry;
      return error;
    }

    function displayProgress(value) {
      output.value = percent(value);
      output.textContent = percent(value);
      slider.setAttribute('aria-valuetext', percent(value));
      slider.style.setProperty('--time-progress', percent(value));
    }

    function setReady(value) {
      for (const entry of entries) {
        if (value) {
          entry.canvas.dataset.ready = 'true';
          if (entry.frame) entry.frame.dataset.ready = 'true';
        } else {
          delete entry.canvas.dataset.ready;
          if (entry.frame) delete entry.frame.dataset.ready;
        }
      }
    }

    function release() {
      stopObserving();
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
        frameId = null;
      }
      for (const cancel of Array.from(pending)) cancel();
      for (const remove of Array.from(listeners)) remove();
      for (const entry of entries) {
        const video = entry.video;
        if (video) {
          pause(video);
          // Remove listeners before load() emits abort/emptied during release.
          try { video.removeAttribute('src'); video.load(); } catch (_) { /* Already unavailable. */ }
          if (video.parentNode) video.parentNode.removeChild(video);
          entry.video = null;
        }
        for (const surface of [entry.front, entry.back]) {
          if (surface) { surface.canvas.width = 0; surface.canvas.height = 0; }
        }
        entry.front = null;
        entry.back = null;
      }
      window.removeEventListener('pagehide', onPageHide);
    }

    function fail(error) {
      if (inactive()) return;
      failed = true;
      slider.disabled = true;
      slider.value = String(committed === null ? 0 : committed);
      displayProgress(committed === null ? 0 : committed);
      root.setAttribute('aria-busy', 'false');
      status.textContent = 'The synchronized simulation timeline is unavailable. All charts have stopped updating. Reload this page to try again.';
      if (error && error.entry && error.entry.error) {
        error.entry.error.textContent = 'This chart could not be updated. The shared timeline has stopped.';
        error.entry.error.hidden = false;
      }
      release();
    }

    dispose = function () {
      if (stopped) return;
      stopped = true;
      slider.disabled = true;
      slider.value = String(committed === null ? 0 : committed);
      displayProgress(committed === null ? 0 : committed);
      root.setAttribute('aria-busy', 'false');
      if (!failed) status.textContent = 'The simulation timeline is inactive. Reload this page to continue.';
      release();
    };

    slider.min = '0';
    slider.max = '100';
    slider.step = '0.1';
    slider.value = '0';
    slider.disabled = true;
    displayProgress(0);
    root.setAttribute('aria-busy', 'false');
    status.textContent = 'The simulation timeline will load when this section is nearby.';

    const canvases = Array.from(root.querySelectorAll('canvas.simulation-chart'));
    entries = canvases.map(canvas => {
      const frame = canvas.closest('.simulation-frame');
      const card = canvas.closest('.simulation-card') || (frame && frame.parentElement);
      const error = card ? card.querySelector('.simulation-chart-error') : null;
      if (error) { error.hidden = true; error.textContent = ''; }
      return { canvas, frame, error, source: canvas.dataset.videoSrc, video: null, context: null, front: null, back: null };
    });
    setReady(false);
    const sources = new Set(entries.map(entry => entry.source));
    const sourcePattern = /^\.\/assets\/videos\/(fixed|random)\/(net-energy-comparison|motor-[123]-torque)\.mp4$/;
    if (entries.length !== 8 || sources.size !== 8 || entries.some(entry => !sourcePattern.test(entry.source))) {
      fail(new Error('Eight distinct local simulation videos are required.'));
      return;
    }

    // Every wait has cancellation and a deadline, including an unchanged 0 -> 0 seek.
    function waitFor(entry, events, predicate, timeout, action) {
      return new Promise((resolve, reject) => {
        if (inactive()) { reject(CANCELLED); return; }
        let settled = false;
        let timer = null;
        const removeEvents = [];
        const finish = function (error) {
          if (settled) return;
          settled = true;
          if (timer !== null) window.clearTimeout(timer);
          for (const remove of removeEvents) remove();
          pending.delete(cancel);
          if (error) reject(error); else resolve();
        };
        const cancel = () => finish(CANCELLED);
        const check = function () {
          if (settled) return;
          if (inactive()) { finish(CANCELLED); return; }
          try {
            if (entry.video.error) throw sourceError(entry, 'A simulation video could not be decoded.');
            if (predicate()) finish();
          } catch (error) {
            finish(error.entry ? error : sourceError(entry, 'A simulation frame could not be prepared.'));
          }
        };
        pending.add(cancel);
        for (const event of events) removeEvents.push(listen(entry.video, event, check));
        timer = window.setTimeout(() => finish(sourceError(entry, 'A simulation frame timed out.')), timeout);
        try {
          if (action) action();
          check();
        } catch (_) {
          finish(sourceError(entry, 'A simulation video could not be loaded or positioned.'));
        }
      });
    }

    function loadSource(entry) {
      const video = entry.video;
      return waitFor(entry, ['loadedmetadata', 'loadeddata', 'canplay', 'durationchange'], function () {
        if (video.readyState >= 1 && (!Number.isFinite(video.duration) || video.duration <= 0)) {
          throw sourceError(entry, 'A simulation video has no finite duration.');
        }
        return video.readyState >= 2 && !video.seeking && video.videoWidth > 0 && video.videoHeight > 0;
      }, LOAD_TIMEOUT_MS, function () {
        video.setAttribute('src', entry.source);
        video.load();
        pause(video);
      });
    }

    function seekSource(entry, progress) {
      const video = entry.video;
      // Percent is relative video progress only. No physical simulation seconds are inferred.
      const lastFrame = Math.max(0, video.duration - Math.min(END_FRAME_SECONDS, video.duration / 2));
      const target = Math.min(video.duration * progress / 100, lastFrame);
      return waitFor(entry, ['seeked', 'loadeddata', 'canplay'], function () {
        return !video.seeking && video.readyState >= 2;
      }, SEEK_TIMEOUT_MS, function () {
        pause(video);
        if (Math.abs(video.currentTime - target) > 0.000001) video.currentTime = target;
      });
    }

    function surfaceFor(entry) {
      const canvas = document.createElement('canvas');
      canvas.width = entry.canvas.width;
      canvas.height = entry.canvas.height;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw sourceError(entry, 'Canvas rendering is unavailable.');
      return { canvas, context };
    }

    function drawBatch(progress) {
      return new Promise((resolve, reject) => {
        const cancel = function () {
          pending.delete(cancel);
          reject(CANCELLED);
        };
        pending.add(cancel);
        frameId = window.requestAnimationFrame(function () {
          frameId = null;
          pending.delete(cancel);
          if (inactive()) { reject(CANCELLED); return; }
          // A newer input invalidates the entire batch, never just some charts.
          if (committed !== null && progress !== desired) { resolve(false); return; }
          let activeEntry = null;
          let presenting = false;
          try {
            for (const entry of entries) {
              activeEntry = entry;
              if (entry.context.isContextLost && entry.context.isContextLost()) {
                throw sourceError(entry, 'Canvas rendering was interrupted.');
              }
              if (!entry.back) entry.back = surfaceFor(entry);
              // Decoder/draw failures affect only staging canvases, not the visible batch.
              entry.back.context.drawImage(entry.video, 0, 0, entry.canvas.width, entry.canvas.height);
            }
            presenting = true;
            for (const entry of entries) {
              activeEntry = entry;
              entry.context.drawImage(entry.back.canvas, 0, 0);
            }
            // Retain one complete batch for rollback; reuse its buffers next time.
            // At most sixteen full-resolution staging/rollback canvases are allocated.
            for (const entry of entries) {
              const previous = entry.front;
              entry.front = entry.back;
              entry.back = previous;
            }
            committed = progress;
            slider.value = String(progress);
            displayProgress(progress);
            setReady(true);
            resolve(true);
          } catch (error) {
            if (presenting && committed !== null) {
              let restored = true;
              for (const entry of entries) {
                try { entry.context.drawImage(entry.front.canvas, 0, 0); } catch (_) { restored = false; }
              }
              // A lost display context cannot retain pixels: restore all real start-frame fallbacks.
              if (!restored) { setReady(false); committed = 0; }
            }
            reject(error.entry ? error : sourceError(activeEntry, 'A simulation frame could not be drawn.'));
          }
        });
      });
    }

    async function run() {
      if (inactive() || working || !loaded) return;
      working = true;
      try {
        while (!inactive()) {
          const progress = committed === null ? 0 : desired;
          if (committed !== null && progress === committed) break;
          root.setAttribute('aria-busy', 'true');
          status.textContent = committed === null ? 'Preparing the starting frames for all eight charts...' : 'Updating all eight charts together...';
          await Promise.all(entries.map(entry => seekSource(entry, progress)));
          if (inactive()) return;
          if (committed !== null && progress !== desired) continue;
          await drawBatch(progress);
        }
        if (!inactive()) {
          slider.disabled = false;
          root.setAttribute('aria-busy', 'false');
          status.textContent = 'All eight charts are synchronized.';
        }
      } catch (error) {
        if (!inactive()) fail(error);
      } finally {
        working = false;
      }
    }

    function scheduleWork() {
      if (inactive() || working || !loaded || frameId !== null) return;
      frameId = window.requestAnimationFrame(function () {
        frameId = null;
        if (!inactive()) run();
      });
    }

    listen(slider, 'input', function () {
      if (inactive() || committed === null) return;
      const value = Number(slider.value);
      if (!Number.isFinite(value)) { slider.value = String(desired); return; }
      desired = Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
      slider.value = String(desired);
      slider.setAttribute('aria-valuetext', percent(desired));
      if (working || desired !== committed) {
        root.setAttribute('aria-busy', 'true');
        status.textContent = 'Updating all eight charts together...';
      }
      scheduleWork();
    });
    listen(document, 'visibilitychange', function () {
      if (document.hidden) for (const entry of entries) pause(entry.video);
    });

    function start() {
      if (started || inactive()) return;
      started = true;
      stopObserving();
      root.setAttribute('aria-busy', 'true');
      status.textContent = 'Loading all eight simulation charts...';
      try {
        for (const entry of entries) {
          entry.context = entry.canvas.getContext('2d', { alpha: false });
          if (!entry.context) throw sourceError(entry, 'Canvas rendering is unavailable.');
          const video = document.createElement('video');
          entry.video = video;
          video.hidden = true;
          video.style.display = 'none';
          video.controls = false;
          video.autoplay = false;
          video.loop = false;
          video.preload = 'auto';
          video.muted = true;
          video.defaultMuted = true;
          video.playsInline = true;
          video.disableRemotePlayback = true;
          video.tabIndex = -1;
          video.setAttribute('hidden', '');
          video.setAttribute('muted', '');
          video.setAttribute('playsinline', '');
          video.setAttribute('disableRemotePlayback', '');
          video.setAttribute('tabindex', '-1');
          video.setAttribute('aria-hidden', 'true');
          listen(video, 'error', () => fail(sourceError(entry, 'A simulation video could not be decoded.')));
          listen(video, 'abort', () => fail(sourceError(entry, 'A simulation video load was interrupted.')));
          listen(video, 'play', () => pause(video));
          listen(video, 'playing', () => pause(video));
          root.appendChild(video);
          pause(video);
        }
        Promise.all(entries.map(loadSource)).then(function () {
          if (inactive()) return;
          loaded = true;
          scheduleWork();
        }, function (error) {
          if (!inactive()) fail(error);
        });
      } catch (error) {
        fail(error);
      }
    }

    if (typeof window.IntersectionObserver === 'function') {
      const observer = new window.IntersectionObserver(function (observations) {
        if (observations.some(entry => entry.target === root && entry.isIntersecting)) start();
      }, { rootMargin: PRELOAD_MARGIN + 'px 0px', threshold: 0 });
      stopObserving = () => observer.disconnect();
      observer.observe(root);
    } else {
      const checkNearby = function () {
        if (inactive() || started) return;
        const rect = root.getBoundingClientRect();
        const height = window.innerHeight || document.documentElement.clientHeight;
        if (rect.bottom >= -PRELOAD_MARGIN && rect.top <= height + PRELOAD_MARGIN) start();
      };
      const removeScroll = listen(window, 'scroll', checkNearby, { passive: true });
      const removeResize = listen(window, 'resize', checkNearby);
      stopObserving = function () { removeScroll(); removeResize(); };
      checkNearby();
    }
  }
})();
