/* Illustrative motion — not validated simulation. */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, H = 1 / 240, EPS = 1e-5;
  const defaults = {
    kL: .55, kD: .18, b: .45, q: .25, inertia: 1.8,
    windResponse: 3.5, motorResponse: 8, spinGain: 6
  };
  const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
  const wrap = angle => ((angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
  function parameters(values = {}) {
    const result = {};
    for (const key of Object.keys(defaults)) {
      const value = values[key];
      const positive = key === 'inertia' || key.endsWith('Response');
      result[key] = Number.isFinite(value) && (positive ? value > 0 : value >= 0)
        ? value : defaults[key];
    }
    return result;
  }
  function axisUnit(axis = {}) {
    const x = finite(axis.x, 1), z = finite(axis.z), length = Math.hypot(x, z);
    return length > 0 ? { x: x / length, z: z / length } : { x: 1, z: 0 };
  }
  const offset = cylinder => ({ x: finite(cylinder.x), z: finite(cylinder.z) });

  // Offsets here are normalized by one fixed maximum CAD radius, never per arm.
  // +Y rotation: (x,z) -> (x cos + z sin, z cos - x sin).
  function forces(axis, offsets, phase, omega, wind, p, enabled, cylinders) {
    const cos = Math.cos(phase), sin = Math.sin(phase);
    let torque = 0;
    for (let i = 0; i < offsets.length; i++) {
      const arm = offsets[i], c = cylinders[i];
      c.x = arm.x * cos + arm.z * sin;
      c.z = arm.z * cos - arm.x * sin;
      const radius = Math.hypot(c.x, c.z);
      // Uncalibrated controller uses a fixed spatial axis and ignores wind sign.
      c.target = enabled && radius > 0
        ? -p.spinGain * Math.abs(wind) * (c.x * axis.x + c.z * axis.z) / radius : 0;
      c.relativeX = wind * axis.x - omega * c.z;
      c.relativeZ = wind * axis.z + omega * c.x;
      const lift = enabled ? p.kL * c.spin : 0;
      const drag = enabled ? p.kD * Math.hypot(c.relativeX, c.relativeZ) : 0;
      c.liftX = -lift * c.relativeZ;
      c.liftZ = lift * c.relativeX;
      c.dragX = drag * c.relativeX;
      c.dragZ = drag * c.relativeZ;
      c.torque = c.z * (c.liftX + c.dragX) - c.x * (c.liftZ + c.dragZ);
      torque += c.torque;
    }
    return torque;
  }

  // Pure fixed-pose evaluator: cylinders are already normalized offsets;
  // spins are absolute world angular velocities. No caller arrays are changed.
  function computeForces(options = {}) {
    const p = parameters(options.parameters), omega = finite(options.omega);
    const offsets = (options.cylinders || []).map(offset);
    const cylinders = offsets.map((_, i) => ({ spin: finite((options.spins || [])[i]) }));
    const torque = forces(axisUnit(options.axis), offsets, finite(options.phase), omega,
      finite(options.wind), p, options.enabled !== false, cylinders);
    const netTorque = torque - p.b * omega - p.q * Math.abs(omega) * omega;
    return { torque, netTorque, acceleration: netTorque / p.inertia, cylinders };
  }

  function create(options = {}) {
    const p = parameters(options.parameters), axis = axisUnit(options.axis);
    const offsets = (options.cylinders || []).map(offset);
    const radius = offsets.reduce((max, arm) => Math.max(max, Math.hypot(arm.x, arm.z)), 0) || 1;
    offsets.forEach(arm => { arm.x /= radius; arm.z /= radius; });
    const cylinders = offsets.map(() => ({
      phase: 0, spin: 0, target: 0, x: 0, z: 0,
      relativeX: 0, relativeZ: 0, liftX: 0, liftZ: 0, dragX: 0, dragZ: 0, torque: 0
    }));
    const state = {
      phase: 0, omega: 0, acceleration: 0, wind: 0, torque: 0, netTorque: 0,
      mode: 'Stopped', direction: 'Stopped', cylinders
    };
    let accumulator = 0, powered = false, requested = 0;
    const windBlend = -Math.expm1(-p.windResponse * H);
    const motorBlend = -Math.expm1(-p.motorResponse * H);

    // Keep the reported forces, motor targets and torque aligned to the pose.
    function sample() {
      state.torque = forces(axis, offsets, state.phase, state.omega, state.wind, p, powered, cylinders);
      state.netTorque = state.torque - p.b * state.omega - p.q * Math.abs(state.omega) * state.omega;
      state.acceleration = state.netTorque / p.inertia;
      state.direction = state.omega > 0 ? 'Counterclockwise' : state.omega < 0 ? 'Clockwise' : 'Stopped';
      if (state.omega === 0 && Math.abs(state.acceleration) < EPS) state.mode = 'Stopped';
      else if (!powered || (requested === 0 && state.wind === 0 && cylinders.every(c => c.spin === 0))) {
        state.mode = 'Coasting';
      } else if (Math.abs(state.acceleration) < (state.mode === 'Steady' ? .02 : .01) * Math.max(.1, Math.abs(state.omega))) state.mode = 'Steady';
      else state.mode = state.omega === 0 || state.omega * state.acceleration > 0 ? 'Accelerating' : 'Braking';
      return state;
    }

    function step() {
      const idleInput = requested === 0;
      state.wind += (requested - state.wind) * windBlend;
      if (idleInput && Math.abs(state.wind) < EPS) state.wind = 0;
      // Refresh the fixed-reference controller before independent motor lags.
      sample();
      for (const c of cylinders) {
        c.spin += (c.target - c.spin) * motorBlend;
        if (idleInput && Math.abs(c.spin) < EPS && Math.abs(c.target) < EPS) c.spin = 0;
      }
      sample();
      // Signed semi-implicit integration; no target main speed or direction clamp.
      state.omega += state.acceleration * H;
      const carrierStep = state.omega * H;
      state.phase = wrap(state.phase + carrierStep);
      for (const c of cylinders) c.phase = wrap(c.phase + c.spin * H - carrierStep);
      if (idleInput && Math.abs(state.omega) < EPS && Math.abs(state.netTorque) < EPS) state.omega = 0;
    }

    function advance(dt, enabled, signedRequested) {
      powered = Boolean(enabled);
      requested = powered ? Math.max(-1, Math.min(1, finite(signedRequested))) : 0;
      // Clamp elapsed time once; fixed steps never retain a hidden stall backlog.
      accumulator += Math.max(0, Math.min(.25, finite(dt)));
      while (accumulator + 1e-12 >= H) {
        step();
        accumulator = Math.max(0, accumulator - H);
      }
      sample();
      const active = requested !== 0 || state.wind !== 0 || state.omega !== 0 ||
        cylinders.some(c => c.spin !== 0 || c.target !== 0);
      if (!active) accumulator = 0;
      return active;
    }

    function stop(resetPose = false) {
      powered = false; requested = 0; accumulator = 0;
      state.wind = 0; state.omega = 0;
      if (resetPose) state.phase = 0;
      for (const c of cylinders) {
        c.spin = 0; c.target = 0;
        if (resetPose) c.phase = 0;
      }
      return sample();
    }
    // Wake interactions and motor reaction torque/energy are intentionally omitted.
    sample();
    return { state, advance, stop, reset: () => stop(true), sample };
  }

  const api = { create, computeForces };
  if (root) root.MagSpinDynamics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
