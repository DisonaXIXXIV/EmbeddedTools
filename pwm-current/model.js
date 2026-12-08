"use strict";

const DC_VOLTAGE = 540;
const PHASE_RESISTANCE = 0.5;
const PHASE_INDUCTANCE = 0.002;
const SQRT3 = Math.sqrt(3);
const ACTIVE_VECTOR_LENGTH = 2 * DC_VOLTAGE / 3;

function phaseReferences({ alpha, beta }) {
  return [alpha, (-alpha + SQRT3 * beta) / 2, (-alpha - SQRT3 * beta) / 2];
}

function limitVector(vector) {
  const phases = phaseReferences(vector);
  const spread = Math.max(...phases) - Math.min(...phases);
  const scale = spread > DC_VOLTAGE ? DC_VOLTAGE / spread : 1;
  return { alpha: vector.alpha * scale, beta: vector.beta * scale };
}

function compareForVector(vector, mode, period) {
  const phases = phaseReferences(limitVector(vector));
  const min = Math.min(...phases);
  const max = Math.max(...phases);
  let offset = (DC_VOLTAGE - max - min) / 2;

  // DPWM min-max clamps the reference with the largest absolute voltage.
  if (mode === "min" || (mode === "min-max" && -min > max)) offset = -min;
  if (mode === "max" || (mode === "min-max" && max >= -min)) offset = DC_VOLTAGE - max;

  return phases.map(phase => Math.max(0, Math.min(period, Math.round((phase + offset) / DC_VOLTAGE * period))));
}

function voltageFromGates(gates) {
  const neutral = (gates[0] + gates[1] + gates[2]) / 3;
  return gates.map(gate => (gate - neutral) * DC_VOLTAGE);
}

function vectorFromCompare(compare, period) {
  const phases = voltageFromGates(compare.map(value => value / period));
  return { alpha: phases[0], beta: (phases[1] - phases[2]) / SQRT3 };
}

function switchingIntervals(period, compare) {
  const end = 2 * period;
  const switching = compare.filter(value => value > 0 && value < period);
  const edges = [...new Set([0, end, ...switching, ...switching.map(value => end - value)])].sort((a, b) => a - b);

  return edges.slice(1).map((stop, index) => {
    const start = edges[index];
    const midpoint = (start + stop) / 2;
    const carrier = Math.min(midpoint, end - midpoint);
    const gates = compare.map(value => Number(value === period || carrier < value));
    return { start, stop, gates, voltages: voltageFromGates(gates) };
  });
}

function simulatePeriod(period, compare, clockHz) {
  const intervals = switchingIntervals(period, compare);
  const mean = voltageFromGates(compare.map(value => value / period)).map(voltage => voltage / PHASE_RESISTANCE);
  const gain = ticks => -Math.expm1(-PHASE_RESISTANCE / PHASE_INDUCTANCE * ticks / clockHz);

  function advance(current, interval, ticks) {
    const fraction = gain(ticks);
    return current.map((ripple, phase) => {
      const equilibrium = interval.voltages[phase] / PHASE_RESISTANCE - mean[phase];
      return ripple + (equilibrium - ripple) * fraction;
    });
  }

  // Solve the periodic initial condition for the deviation from the mean current.
  // The response to one period from zero is the initial ripple times (1 - exp(-RT/L)).
  const response = intervals.reduce((ripple, interval) =>
    advance(ripple, interval, interval.stop - interval.start), [0, 0, 0]);
  const initial = response.map(value => value / gain(2 * period));
  const samples = [{ tick: 0, ripple: initial }];

  let ripple = initial;
  for (const interval of intervals) {
    const length = interval.stop - interval.start;
    for (let step = 1; step <= 12; step++) {
      const elapsed = length * step / 12;
      samples.push({ tick: interval.start + elapsed, ripple: advance(ripple, interval, elapsed) });
    }
    ripple = samples.at(-1).ripple;
  }

  const peakToPeak = mean.map((_, phase) => {
    const values = samples.map(sample => sample.ripple[phase]);
    return Math.max(...values) - Math.min(...values);
  });

  return { intervals, samples, mean, peakToPeak };
}
