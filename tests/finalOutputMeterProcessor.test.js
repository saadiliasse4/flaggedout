import assert from 'node:assert/strict';
import test from 'node:test';

const reports = [];
globalThis.sampleRate = 4;
globalThis.AudioWorkletProcessor = class {
  constructor() {
    this.port = {
      postMessage(message) {
        reports.push(message);
      }
    };
  }
};
globalThis.registerProcessor = (_name, Processor) => {
  globalThis.FinalOutputMeterProcessor = Processor;
};

await import('../src/finalOutputMeterProcessor.js');

function processQuantum(processor, samples, secondarySamples = null) {
  const primaryInput = [Float32Array.from(samples)];
  const inputs = [primaryInput, secondarySamples ? [Float32Array.from(secondarySamples)] : []];
  const output = [new Float32Array(samples.length), new Float32Array(samples.length)];
  processor.process(inputs, [output]);
  return {
    output,
    statistics: reports.at(-1).data
  };
}

test('measures a rolling one-second RMS and excludes silence from active minimum', () => {
  const processor = new globalThis.FinalOutputMeterProcessor();
  for (let index = 0; index < 3; index++) {
    const partial = processQuantum(processor, [0.5]);
    assert.equal(partial.statistics.currentRmsDbfs, null);
  }

  const active = processQuantum(processor, [-0.5]);
  assert.ok(Math.abs(active.statistics.currentRmsDbfs - 20 * Math.log10(0.5)) < 0.001);
  assert.equal(active.statistics.minimumActiveRmsDbfs, active.statistics.currentRmsDbfs);

  const silent = processQuantum(processor, [0, 0, 0, 0]);
  assert.equal(silent.statistics.currentRmsDbfs, -Infinity);
  assert.equal(silent.statistics.minimumActiveRmsDbfs, active.statistics.currentRmsDbfs);
  assert.equal(silent.statistics.silentSeconds, 1);
  assert.ok(Math.abs(silent.statistics.averageRmsDbfs - 10 * Math.log10(0.125)) < 0.001);
});

test('mixes additional output before measuring peaks and can reset session statistics', () => {
  const processor = new globalThis.FinalOutputMeterProcessor();
  const mixed = processQuantum(processor, [0.25, 0.25, 0.25, 0.25], [0.25, 0.25, 0.25, 0.25]);
  assert.deepEqual([...mixed.output[0]], [0.5, 0.5, 0.5, 0.5]);
  assert.ok(Math.abs(mixed.statistics.currentRmsDbfs - 20 * Math.log10(0.5)) < 0.001);

  const clipped = processQuantum(processor, [1.01, 0, 0, 0]);
  assert.ok(clipped.statistics.clippedSamples > 0);
  assert.ok(Math.abs(clipped.statistics.samplePeakDbfs - 20 * Math.log10(1.01)) < 0.001);

  processor.port.onmessage({ data: { type: 'reset' } });
  const reset = reports.at(-1).data;
  assert.equal(reset.currentRmsDbfs, null);
  assert.equal(reset.averageRmsDbfs, null);
  assert.equal(reset.clippedSamples, 0);
  assert.equal(reset.sessionSeconds, 0);
});

test('accounts for silent time while the audio context is suspended', () => {
  const processor = new globalThis.FinalOutputMeterProcessor();
  processQuantum(processor, [0.5, 0.5, 0.5, 0.5]);
  processor.port.onmessage({ data: { type: 'account-silence', seconds: 2 } });
  const statistics = reports.at(-1).data;
  assert.equal(statistics.currentRmsDbfs, -Infinity);
  assert.ok(Math.abs(statistics.minimumActiveRmsDbfs - 20 * Math.log10(0.5)) < 0.001);
  assert.equal(statistics.silentSeconds, 2);
  assert.equal(statistics.sessionSeconds, 3);
  assert.ok(Math.abs(statistics.averageRmsDbfs - 10 * Math.log10(1 / 12)) < 0.001);
});
