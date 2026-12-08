"use strict";

const periodInputs = [...document.querySelectorAll("[data-period]")];
const compareInputs = [...document.querySelectorAll("[data-compare]")];
const dutyOutputs = [...document.querySelectorAll("[data-duty]")];
const currentOutputs = [...document.querySelectorAll("#current-values output")];
const clockInput = document.getElementById("clock");
const modeInput = document.getElementById("modulation");
const frequencyOutput = document.getElementById("frequency");
const voltageOutput = document.getElementById("voltage");
const vectorCanvas = document.getElementById("vector");
const carrierCanvas = document.getElementById("carrier");
const pulsesCanvas = document.getElementById("pulses");
const currentsCanvas = document.getElementById("currents");
const phaseNames = ["A", "B", "C"];
const corners = ["100", "110", "010", "011", "001", "101"];
const PLOT_LEFT = 84;
const PLOT_RIGHT = 8;

const state = { period: 5000, clockMHz: 100, mode: "cpwm", target: { alpha: 135, beta: 90 } };
state.compare = compareForVector(state.target, state.mode, state.period);
let timeView = { start: 0, end: 3 };
let vectorPointer = null;

function format(value, decimals = 2) {
  const rounded = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
  return rounded.toLocaleString("ru-RU", { maximumFractionDigits: decimals, useGrouping: false });
}

function surface(canvas) {
  const box = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  const width = Math.round(box.width * pixelRatio);
  const height = Math.round(box.height * pixelRatio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, box.width, box.height);
  context.font = "12px system-ui, sans-serif";
  context.textBaseline = "middle";
  return { context, width: box.width, height: box.height };
}

function palette() {
  const style = getComputedStyle(document.documentElement);
  const color = name => style.getPropertyValue(`--${name}`).trim();
  return {
    text: color("text"), muted: color("muted"), grid: color("grid"), axis: color("axis"),
    accent: color("accent"), fill: color("vector-fill"),
    phases: [color("phase-a"), color("phase-b"), color("phase-c")],
  };
}

function line(ctx, color, x1, y1, x2, y2, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function vectorGeometry(width, height) {
  const radius = Math.min((width - 72) / 2, (height - 42) / SQRT3);
  const scale = radius / ACTIVE_VECTOR_LENGTH;
  const centerX = width / 2;
  const centerY = height / 2;
  return { radius, scale, centerX, centerY };
}

function drawVector(vector, colors) {
  const { context: ctx, width, height } = surface(vectorCanvas);
  const { radius, scale, centerX, centerY } = vectorGeometry(width, height);
  const vertices = corners.map((_, index) => {
    const angle = index * Math.PI / 3;
    return { dx: Math.cos(angle), dy: -Math.sin(angle) };
  });

  ctx.beginPath();
  vertices.forEach(({ dx, dy }, index) => {
    const x = centerX + dx * radius;
    const y = centerY + dy * radius;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = colors.fill;
  ctx.fill();
  ctx.strokeStyle = colors.axis;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "center";
  vertices.forEach(({ dx, dy }, index) => {
    if (index !== 0 && index !== 3) {
      line(ctx, colors.grid, centerX, centerY, centerX + dx * radius, centerY + dy * radius);
    }
    ctx.fillStyle = colors.muted;
    ctx.fillText(corners[index], centerX + dx * (radius + 16), centerY + dy * (radius + 16));
  });
  const apothem = radius * SQRT3 / 2;
  line(ctx, colors.axis, centerX - radius, centerY, centerX + radius, centerY);
  line(ctx, colors.axis, centerX, centerY + apothem, centerX, centerY - apothem);
  ctx.fillStyle = colors.muted;
  ctx.fillText("α", centerX + radius + 15, centerY + 15);
  ctx.fillText("β", centerX, centerY - apothem - 12);

  const dx = vector.alpha * scale;
  const dy = -vector.beta * scale;
  const headX = centerX + dx;
  const headY = centerY + dy;
  line(ctx, colors.accent, centerX, centerY, headX, headY, 2.5);
  ctx.fillStyle = colors.accent;
  ctx.beginPath();
  const length = Math.hypot(dx, dy);
  if (length < 6) {
    ctx.arc(headX, headY, 3, 0, 2 * Math.PI);
  } else {
    const ux = dx / length;
    const uy = dy / length;
    ctx.moveTo(headX, headY);
    ctx.lineTo(headX - 10 * ux + 4.5 * uy, headY - 10 * uy - 4.5 * ux);
    ctx.lineTo(headX - 10 * ux - 4.5 * uy, headY - 10 * uy + 4.5 * ux);
    ctx.closePath();
  }
  ctx.fill();
}

function plot(canvas, laneCount, colors) {
  const { context: ctx, width, height } = surface(canvas);
  const left = PLOT_LEFT;
  const right = width - PLOT_RIGHT;
  const top = 8;
  const bottom = height - 23;
  const laneHeight = (bottom - top) / laneCount;
  const cycleTicks = 2 * state.period;
  const firstTick = timeView.start * cycleTicks;
  const lastTick = timeView.end * cycleTicks;
  const span = lastTick - firstTick;
  const firstCycle = Math.floor(timeView.start);
  const cycleStarts = Array.from({ length: Math.ceil(timeView.end) - firstCycle }, (_, index) =>
    (firstCycle + index) * cycleTicks);
  const x = tick => left + (tick - firstTick) / span * (right - left);
  const lastTime = lastTick / state.clockMHz;
  const [timeScale, unit] = lastTime >= 1e6 ? [1e6, "с"] : lastTime >= 1e3 ? [1e3, "мс"] : [1, "мкс"];
  const labelStep = span / (4 * state.clockMHz * timeScale);
  const decimals = Math.max(0, Math.ceil(-Math.log10(labelStep)) + 1);

  for (let index = 0; index <= 4; index++) {
    const tick = firstTick + index / 4 * span;
    const position = x(tick);
    line(ctx, colors.grid, position, top, position, bottom);
    ctx.fillStyle = colors.muted;
    ctx.textAlign = index === 0 ? "left" : index === 4 ? "right" : "center";
    const time = format(tick / state.clockMHz / timeScale, decimals);
    ctx.fillText(index === 4 ? `${time} ${unit}` : time, position, bottom + 12);
  }

  function lane(index) {
    const base = top + index * laneHeight;
    return { top: base + 8, middle: base + laneHeight / 2, bottom: base + laneHeight - 8 };
  }

  function label(text, y, color, align = "right") {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, align === "left" ? 0 : left - 8, y);
  }

  function clipTraces() {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
  }

  return { ctx, left, right, x, lane, label, cycleStarts, clipTraces };
}

function drawCarrier(colors) {
  const { ctx, left, right, x, lane, label, cycleStarts, clipTraces } = plot(carrierCanvas, 1, colors);
  const bounds = lane(0);
  const y = count => bounds.bottom - count / state.period * (bounds.bottom - bounds.top);
  label("TBCTR", bounds.middle, colors.muted, "left");
  label(format(state.period, 0), bounds.top, colors.muted);
  label("0", bounds.bottom, colors.muted);

  clipTraces();
  // Offset the colored dashes so coinciding CMPA levels remain distinguishable.
  ctx.setLineDash([6, 15]);
  state.compare.forEach((value, phase) => {
    ctx.lineDashOffset = -7 * phase;
    line(ctx, colors.phases[phase], left, y(value), right, y(value), 2);
  });
  ctx.setLineDash([]);
  for (const start of cycleStarts) {
    line(ctx, colors.text, x(start), bounds.bottom, x(start + state.period), bounds.top, 1.5);
    line(ctx, colors.text, x(start + state.period), bounds.top, x(start + 2 * state.period), bounds.bottom, 1.5);
  }
  ctx.restore();
}

function drawPulses(intervals, colors) {
  const { ctx, left, right, x, lane, label, cycleStarts, clipTraces } = plot(pulsesCanvas, 3, colors);
  phaseNames.forEach((name, phase) => {
    const bounds = lane(phase);
    const y = gate => gate ? bounds.top : bounds.bottom;
    line(ctx, colors.grid, left, bounds.bottom, right, bounds.bottom);
    label(name, bounds.middle, colors.phases[phase], "left");
    label("1", bounds.top, colors.muted);
    label("0", bounds.bottom, colors.muted);

    clipTraces();
    ctx.strokeStyle = colors.phases[phase];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x(cycleStarts[0]), y(intervals[0].gates[phase]));
    for (const start of cycleStarts) {
      for (const interval of intervals) {
        const level = y(interval.gates[phase]);
        ctx.lineTo(x(start + interval.start), level);
        ctx.lineTo(x(start + interval.stop), level);
      }
    }
    ctx.stroke();
    ctx.restore();
  });
}

function drawCurrents({ samples, mean }, colors) {
  const { ctx, left, right, x, lane, label, cycleStarts, clipTraces } = plot(currentsCanvas, 3, colors);
  const maxRipple = Math.max(...samples.flatMap(sample => sample.ripple.map(Math.abs)));
  const span = maxRipple > 1e-9 ? maxRipple * 1.14 : 1;
  const decimals = Math.max(2, Math.ceil(-Math.log10(span)) + 1);

  phaseNames.forEach((name, phase) => {
    const bounds = lane(phase);
    const average = mean[phase];
    const y = ripple => bounds.middle - ripple / span * (bounds.middle - bounds.top);
    label(`i${name}, А`, bounds.middle, colors.phases[phase], "left");
    label(format(average + span, decimals), bounds.top, colors.muted);
    label(format(average, decimals), bounds.middle, colors.muted);
    label(format(average - span, decimals), bounds.bottom, colors.muted);
    line(ctx, colors.grid, left, bounds.middle, right, bounds.middle);

    clipTraces();
    ctx.strokeStyle = colors.phases[phase];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x(cycleStarts[0]), y(samples[0].ripple[phase]));
    for (const start of cycleStarts) {
      for (const sample of samples) ctx.lineTo(x(start + sample.tick), y(sample.ripple[phase]));
    }
    ctx.stroke();
    ctx.restore();
  });
}

function render(editedInput) {
  for (const input of periodInputs) {
    if (input !== editedInput) input.value = state.period;
  }
  compareInputs.forEach((input, phase) => {
    input.max = state.period;
    if (input !== editedInput) input.value = state.compare[phase];
    dutyOutputs[phase].textContent = `${format(100 * state.compare[phase] / state.period)} %`;
  });
  if (clockInput !== editedInput) clockInput.value = state.clockMHz;
  const clockHz = state.clockMHz * 1e6;
  const frequency = clockHz / (2 * state.period);
  const frequencyText = frequency >= 1000 ? `${format(frequency / 1000, 3)} кГц` : `${format(frequency, 3)} Гц`;
  frequencyOutput.textContent = `Частота ШИМ ${frequencyText}`;

  const vector = vectorFromCompare(state.compare, state.period);
  voltageOutput.textContent = `Uα ${format(vector.alpha)} В · Uβ ${format(vector.beta)} В · |U| ${format(Math.hypot(vector.alpha, vector.beta))} В`;

  const trace = simulatePeriod(state.period, state.compare, clockHz);
  currentOutputs.forEach((output, phase) => {
    output.textContent = `${phaseNames[phase]} · сред. ${format(trace.mean[phase])} А · размах ${format(trace.peakToPeak[phase], 5)} А`;
  });
  const colors = palette();
  drawVector(vector, colors);
  drawCarrier(colors);
  drawPulses(trace.intervals, colors);
  drawCurrents(trace, colors);
}

function applyVector(vector) {
  state.target = limitVector(vector);
  state.compare = compareForVector(state.target, state.mode, state.period);
  render();
}

function bindNumber(input, apply, live = false) {
  if (live) {
    input.addEventListener("input", () => {
      if (input.value !== "" && input.validity.valid) {
        apply(input.valueAsNumber);
        render(input);
      }
    });
  }

  input.addEventListener("change", () => {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) apply(Math.max(Number(input.min), Math.min(Number(input.max), value)));
    render();
  });
}

for (const input of periodInputs) {
  bindNumber(input, value => {
    state.period = Math.round(value);
    state.compare = state.target
      ? compareForVector(state.target, state.mode, state.period)
      : state.compare.map(compare => Math.min(compare, state.period));
  });
}

compareInputs.forEach((input, phase) => {
  bindNumber(input, value => {
    state.target = null;
    state.compare[phase] = Math.round(value);
  }, true);
});
bindNumber(clockInput, value => { state.clockMHz = value; }, true);

modeInput.addEventListener("change", () => {
  state.mode = modeInput.value;
  applyVector(state.target ?? vectorFromCompare(state.compare, state.period));
});

function vectorAtPointer(event) {
  const box = vectorCanvas.getBoundingClientRect();
  const { scale, centerX, centerY } = vectorGeometry(box.width, box.height);
  const alpha = (event.clientX - box.left - centerX) / scale;
  const beta = (centerY - (event.clientY - box.top)) / scale;
  const vector = limitVector({ alpha, beta });
  const onHexagon = Math.hypot(alpha - vector.alpha, beta - vector.beta) * scale <= 3;
  return { vector, onHexagon };
}

vectorCanvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || vectorPointer !== null) return;
  const { vector, onHexagon } = vectorAtPointer(event);
  if (!onHexagon) return;
  vectorCanvas.setPointerCapture(event.pointerId);
  vectorPointer = event.pointerId;
  applyVector(vector);
});

vectorCanvas.addEventListener("pointermove", event => {
  if (event.pointerId === vectorPointer) applyVector(vectorAtPointer(event).vector);
});

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  vectorCanvas.addEventListener(type, event => {
    if (event.pointerId === vectorPointer) vectorPointer = null;
  });
}

vectorCanvas.addEventListener("keydown", event => {
  const movement = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
  if (!movement) return;
  event.preventDefault();
  const vector = state.target ?? vectorFromCompare(state.compare, state.period);
  applyVector({ alpha: vector.alpha + 10 * movement[0], beta: vector.beta + 10 * movement[1] });
});

function zoomTime(event) {
  if (event.deltaY === 0 || event.ctrlKey) return;
  event.preventDefault();
  const box = event.currentTarget.getBoundingClientRect();
  const fraction = (event.clientX - box.left - PLOT_LEFT) / (box.width - PLOT_LEFT - PLOT_RIGHT);
  const anchor = Math.max(0, Math.min(1, fraction));
  const length = timeView.end - timeView.start;
  const nextLength = Math.max(0.08, Math.min(24, length * Math.exp(Math.sign(event.deltaY) * 0.22)));
  const start = Math.max(0, timeView.start + anchor * (length - nextLength));
  timeView = { start, end: start + nextLength };
  render(document.activeElement);
}

for (const canvas of [carrierCanvas, pulsesCanvas, currentsCanvas]) {
  canvas.addEventListener("wheel", zoomTime, { passive: false });
}

const observer = new ResizeObserver(() => render(document.activeElement));
for (const canvas of [vectorCanvas, carrierCanvas, pulsesCanvas, currentsCanvas]) observer.observe(canvas);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => render(document.activeElement));
render();
