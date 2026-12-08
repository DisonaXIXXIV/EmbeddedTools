"use strict";

const signalFileParsers = new Map([["csv", parseCsvSignal]]);

function parseSignalFile(file) {
  const extension = file.name.split(".").at(-1).toLowerCase();
  // Файлы с данными CSV раньше принимались и при перетаскивании без расширения.
  const parse = signalFileParsers.get(extension) ?? parseCsvSignal;
  return parse(file);
}

async function parseCsvSignal(file) {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder("utf-8");
  const values = [];
  let pending = "";
  let firstTime = null;
  let lastTime = null;
  let firstLine = true;

  function readLine(text) {
    if (!text.trim()) return;
    if (firstLine) {
      firstLine = false;
      if (/^Time\(s\)\s*,\s*CH\d+\(V\)$/i.test(text.trim())) return;
    }

    const comma = text.indexOf(",");
    if (comma < 0) throw Error(`${file.name}: строка без двух колонок`);
    const time = Number(text.slice(0, comma));
    const voltage = Number(text.slice(comma + 1));
    if (!Number.isFinite(time) || !Number.isFinite(voltage)) {
      throw Error(`${file.name}: некорректное число`);
    }
    if (firstTime === null) firstTime = time;
    lastTime = time;
    values.push(voltage);
  }

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
    pending = lines.pop();
    lines.forEach(readLine);
  }
  readLine(pending + decoder.decode());
  if (values.length < 2 || lastTime <= firstTime) throw Error(`${file.name}: недостаточно отсчётов`);

  const samples = new Float32Array(values);
  const prefix = new Float64Array(samples.length + 1);
  let minimum = Infinity;
  let maximum = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const voltage = samples[i];
    prefix[i + 1] = prefix[i] + voltage;
    minimum = Math.min(minimum, voltage);
    maximum = Math.max(maximum, voltage);
  }

  return {
    name: file.name,
    start: firstTime,
    end: lastTime,
    count: samples.length,
    dt: (lastTime - firstTime) / (samples.length - 1),
    minimum,
    maximum,
    values: samples,
    prefix,
  };
}
