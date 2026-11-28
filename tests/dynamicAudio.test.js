import assert from 'node:assert/strict';
import test from 'node:test';
import { createDynamicAudioEngine } from '../src/dynamicAudio.js';

function createAudioContextMock() {
  const sources = [];
  function parameter(value = 0) {
    return {
      value,
      setValueAtTime(nextValue) { this.value = nextValue; },
      setTargetAtTime(nextValue) { this.value = nextValue; },
      linearRampToValueAtTime(nextValue) { this.value = nextValue; },
      cancelScheduledValues() {}
    };
  }
  function node(properties = {}) {
    return {
      ...properties,
      connect() { return this; },
      disconnect() {}
    };
  }
  return {
    currentTime: 0,
    sampleRate: 48000,
    sources,
    createGain() { return node({ gain: parameter(1) }); },
    createBiquadFilter() {
      return node({
        frequency: parameter(),
        Q: parameter(),
        gain: parameter(),
        type: 'allpass'
      });
    },
    createStereoPanner() { return node({ pan: parameter() }); },
    createBufferSource() {
      const source = node({
        playbackRate: parameter(1),
        start() { this.started = true; },
        stop() {}
      });
      sources.push(source);
      return source;
    },
    async decodeAudioData() { return {}; }
  };
}

test('ball collision sound switch works with Dynamic Audio disabled', async () => {
  const context = createAudioContextMock();
  const output = {};
  const legacyOutput = {};
  const settings = {
    dynamicAudio: false,
    collisionSounds: false,
    soundEnabled: true,
    effectsVolume: 1
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async arrayBuffer() { return new ArrayBuffer(8); }
  });
  const engine = createDynamicAudioEngine(context, output, () => settings, legacyOutput);
  try {
    assert.equal(engine.playSample('collision', '/collision.mp3'), false);

    settings.collisionSounds = true;
    assert.equal(engine.playSample('collision', '/collision.mp3', { baseVolume: 0.8, intensity: 0.5 }), true);
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(context.sources.length, 1);
    assert.equal(context.sources[0].started, true);
    assert.equal(context.sources[0].playbackRate.value, 1);
  } finally {
    engine.dispose();
    globalThis.fetch = originalFetch;
  }
});

test('shot sound follows the shot-volume setting with Dynamic Audio disabled', async () => {
  const context = createAudioContextMock();
  const output = {};
  const legacyOutput = {};
  const settings = {
    dynamicAudio: false,
    collisionSounds: false,
    shotVolume: 0,
    soundEnabled: true,
    effectsVolume: 1
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async arrayBuffer() { return new ArrayBuffer(8); }
  });
  const engine = createDynamicAudioEngine(context, output, () => settings, legacyOutput);
  try {
    assert.equal(engine.playSample('shot', '/shot.mp3'), false);

    settings.shotVolume = 0.8;
    assert.equal(engine.playSample('shot', '/shot.mp3', { baseVolume: settings.shotVolume }), true);
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(context.sources.length, 1);
    assert.equal(context.sources[0].started, true);
    assert.equal(context.sources[0].playbackRate.value, 1);
  } finally {
    engine.dispose();
    globalThis.fetch = originalFetch;
  }
});

test('winner and elimination samples play in legacy mode while sound is enabled', async () => {
  const context = createAudioContextMock();
  const settings = {
    dynamicAudio: false,
    collisionSounds: false,
    shotVolume: 0,
    soundEnabled: true,
    effectsVolume: 1
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async arrayBuffer() { return new ArrayBuffer(8); }
  });
  const engine = createDynamicAudioEngine(context, {}, () => settings, {});
  try {
    assert.equal(engine.playSample('elimination', '/punch.wav', { baseVolume: 1 }), true);
    assert.equal(engine.playSample('winner', '/pop.wav', { baseVolume: 1 }), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(context.sources.length, 2);

    settings.soundEnabled = false;
    assert.equal(engine.playSample('elimination', '/punch.wav'), false);
  } finally {
    engine.dispose();
    globalThis.fetch = originalFetch;
  }
});
